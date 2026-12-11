#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
TARGET="${TARGET:-http://localhost:3000}"
SOURCE_IP="${SOURCE_IP:-203.0.113.200}"
MANAGER="${WAZUH_MANAGER:-$(docker ps --format '{{.Names}}' | grep -m1 -E 'wazuh[._-]manager' || true)}"
ALERT_TIMEOUT="${ALERT_TIMEOUT:-60}"

step() { printf '\n== %s\n' "$1"; }
ok() { printf '  [OK] %s\n' "$1"; }
ko() { printf '  [KO] %s\n' "$1"; exit 1; }

step "1. Application"
docker volume inspect sentinelx-app-logs >/dev/null 2>&1 || docker volume create sentinelx-app-logs >/dev/null
if ! curl -sf "$TARGET/health" >/dev/null; then
  docker compose up -d --build supportdesk
  for _ in $(seq 60); do curl -sf "$TARGET/health" >/dev/null && break; sleep 1; done
fi
curl -sf "$TARGET/health" >/dev/null && ok "SupportDesk répond sur $TARGET" || ko "SupportDesk ne répond pas"

step "2. Événement simulé (auth_failure)"
headers=$(curl -s -D - -H "X-Forwarded-For: $SOURCE_IP" -A "SentinelX-DryRun/1.0" \
  -d "email=admin@supportdesk.local&password=dry-run-wrong-password" "$TARGET/login")
request_id=$(printf '%s' "$headers" | tr -d '\r' | awk -F': ' 'tolower($1)=="x-request-id" {print $2}')
location=$(printf '%s' "$headers" | tr -d '\r' | awk -F': ' 'tolower($1)=="location" {print $2}')
[ -n "$request_id" ] && ok "request_id = $request_id" || ko "pas d'en-tête X-Request-Id"
[ "$location" = "/login?error=1" ] && ok "réponse 302 vers /login?error=1 (échec de connexion)" || ko "redirection inattendue : $location"

step "3. Ligne écrite dans app.json (volume sentinelx-app-logs)"
line=""
for _ in $(seq 20); do
  line=$(docker exec supportdesk grep -F "$request_id" /var/log/app/app.json || true)
  [ -n "$line" ] && break
  sleep 0.25
done
[ -n "$line" ] || ko "ligne introuvable dans /var/log/app/app.json"
echo "  $line"
printf '%s' "$line" | grep -q '"event_type":"auth_failure"' && ok "event_type = auth_failure" || ko "event_type inattendu"
printf '%s' "$line" | grep -q "\"source_ip\":\"$SOURCE_IP\"" && ok "source_ip = $SOURCE_IP" || ko "source_ip inattendue"
printf '%s' "$line" | grep -q 'dry-run-wrong-password' && ko "mot de passe en clair dans le log" || ok "mot de passe masqué"

step "4. Réception par Wazuh"
if [ -z "$MANAGER" ]; then
  echo "  Aucun conteneur wazuh.manager détecté : démarrer Wazuh (docs/wazuh-setup.md) puis relancer, ou définir WAZUH_MANAGER."
  exit 0
fi
ok "manager : $MANAGER"
docker exec "$MANAGER" test -r /var/log/sentinelx/app.json && ok "volume monté dans le manager" || ko "/var/log/sentinelx/app.json absent dans le manager"
alert=""
for _ in $(seq "$ALERT_TIMEOUT"); do
  alert=$(docker exec "$MANAGER" grep -F "$request_id" /var/ossec/logs/alerts/alerts.json 2>/dev/null | tail -1 || true)
  [ -n "$alert" ] && break
  sleep 1
done
[ -n "$alert" ] || ko "aucune alerte pour $request_id après ${ALERT_TIMEOUT}s (localfile, règles chargées ?)"
rule_id=$(printf '%s' "$alert" | grep -o '"rule":{[^}]*"id":"[0-9]*"' | grep -o '"id":"[0-9]*"' | grep -o '[0-9]*')
level=$(printf '%s' "$alert" | grep -o '"level":[0-9]*' | head -1 | grep -o '[0-9]*')
ok "alerte : règle ${rule_id:-?}, niveau ${level:-?}"
printf '%s' "$alert" | grep -q "\"source_ip\":\"$SOURCE_IP\"" && ok "source correcte dans l'alerte" || ko "source_ip absente de l'alerte"
echo
echo "Dry-run réussi : vérifier l'alerte dans le dashboard Wazuh (filtre data.request_id: $request_id)."
