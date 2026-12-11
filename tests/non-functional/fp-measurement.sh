#!/usr/bin/env bash
# Mesure du taux de faux positifs (CONTRACT.md §13) : fenêtre de trafic normal de référence
# (tests/traffic/traffic.js, tag traffic-v1.0) sur la pile complète, puis décompte des alertes
# Wazuh produites pendant la fenêtre. Aucune attaque ne doit tourner pendant la mesure.
#
# Usage : bash tests/non-functional/fp-measurement.sh
# Variables : FP_TAG (suffixe des fichiers de résultats, défaut rules-v3), FP_DURATION (1800),
#             FP_RATE (5), FP_SEED (42).
# Sorties : tests/non-functional/results/fp-measurement-$FP_TAG.json (synthèse),
#           fp-traffic-$FP_TAG.json (rapport du script de trafic), fp-alerts-$FP_TAG.json (alertes brutes).
set -euo pipefail
export MSYS_NO_PATHCONV=1   # Git Bash : ne pas réécrire les chemins passés à docker exec

cd "$(dirname "$0")/../.."
ROOT="$(pwd)"
RESULTS="$ROOT/tests/non-functional/results"
TAG="${FP_TAG:-rules-v3}"
DURATION="${FP_DURATION:-1800}"
RATE="${FP_RATE:-5}"
SEED="${FP_SEED:-42}"
OUT="$RESULTS/fp-measurement-$TAG.json"
mkdir -p "$RESULTS"

state() { docker exec wazuh-manager sh -c "grep -E '^$1=' /var/ossec/var/run/wazuh-analysisd.state" | cut -d"'" -f2; }
app_lines() { docker exec supportdesk sh -c 'wc -l < /var/log/app/app.json' | tr -d ' \r'; }
alert_lines() { docker exec wazuh-manager sh -c 'wc -l < /var/ossec/logs/alerts/alerts.json' | tr -d ' \r'; }

if docker compose ps --format '{{.Name}} {{.Health}}' | grep -vE ' healthy$'; then
  echo "pile non saine : docker compose up -d --wait" >&2; exit 1
fi
if ! git diff --quiet traffic-v1.0 -- tests/traffic/traffic.js; then
  echo "tests/traffic/traffic.js diffère du tag traffic-v1.0 : mesure invalide (CONTRACT.md §13.2)" >&2; exit 1
fi

echo "== dry-run (la chaîne doit lever une alerte avant l'ouverture de la fenêtre)"
bash scripts/dry-run.sh >/dev/null && echo "   OK"
sleep 15   # laisse retomber les règles à seuil et l'indexation du dry-run

received_before=$(state events_received)
dropped_before=$(state events_dropped)
lines_before=$(app_lines)
alerts_before=$(alert_lines)
started=$(date -u +%Y-%m-%dT%H:%M:%S)
t0=$(date +%s)
echo "== fenêtre ouverte $started UTC : ${RATE} req/s pendant ${DURATION} s (graine $SEED)"

docker run --rm --name sentinelx-fp --network sentinelx-net \
  -v "$ROOT/tests/traffic:/traffic:ro" -v "$RESULTS:/out" \
  node:20-alpine node /traffic/traffic.js --target http://supportdesk:3000 \
  --rate "$RATE" --duration "$DURATION" --seed "$SEED" --report "/out/fp-traffic-$TAG.json" --quiet

sleep 30   # dernier cycle de lecture du localfile et indexation
ended=$(date -u +%Y-%m-%dT%H:%M:%S)
wall=$(( $(date +%s) - t0 ))
received_after=$(state events_received)
dropped_after=$(state events_dropped)

# Alertes de la fenêtre (toutes sources), au format JSON lines -> tableau JSON
docker exec wazuh-manager sh -c "tail -n +$((alerts_before + 1)) /var/ossec/logs/alerts/alerts.json" \
  | grep -v 'SentinelX-DryRun' > "$RESULTS/.fp-alerts-$TAG.ndjson" || true
# Événements applicatifs de la fenêtre
docker exec supportdesk sh -c "tail -n +$((lines_before + 1)) /var/log/app/app.json" > "$RESULTS/.fp-app-$TAG.ndjson"

docker run --rm -v "$RESULTS:/out" -e TAG="$TAG" -e STARTED="$started" -e ENDED="$ended" -e WALL="$wall" \
  -e RECEIVED="$((received_after - received_before))" -e DROPPED="$((dropped_after - dropped_before))" \
  -e DURATION="$DURATION" -e RATE="$RATE" node:20-alpine node -e '
const fs = require("fs")
const e = process.env
const lines = f => fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l))
const traffic = require(`/out/fp-traffic-${e.TAG}.json`)
const app = lines(`/out/.fp-app-${e.TAG}.ndjson`).filter(l => l.user_agent !== "SentinelX-DryRun/1.0")
const alerts = lines(`/out/.fp-alerts-${e.TAG}.ndjson`)
const count = (arr, key) => arr.reduce((m, x) => (m[key(x)] = (m[key(x)] || 0) + 1, m), {})
const sd = alerts.filter(a => a.data && a.data.service === "supportdesk")
const other = alerts.filter(a => !(a.data && a.data.service === "supportdesk"))
const dur = (Date.parse(traffic.ended_at) - Date.parse(traffic.started_at)) / 1000
const valid = dur >= Number(e.DURATION) && dur <= Number(e.DURATION) + 100 &&
  Math.abs(traffic.achieved_rate - Number(e.RATE)) <= 0.2 && Number(e.DROPPED) === 0
fs.writeFileSync(`/out/fp-alerts-${e.TAG}.json`, JSON.stringify(sd, null, 1))
const out = {
  window_start: e.STARTED, window_end: e.ENDED, rules_version: e.TAG,
  traffic_version: traffic.version, traffic_requests: traffic.requests, traffic_rate: traffic.achieved_rate,
  traffic_unexpected: traffic.unexpected.length, traffic_network_errors: traffic.networkErrors,
  app_events_in_window: app.length, app_events_by_type: count(app, x => x.event_type),
  app_events_by_level: count(app, x => x.level),
  wazuh_alerts_total: alerts.length, wazuh_alerts_supportdesk: sd.length,
  wazuh_alerts_by_rule: count(sd, a => a.rule.id), other_alerts_by_rule: count(other, a => a.rule.id),
  wall_clock_s: Number(e.WALL), wazuh_events_received: Number(e.RECEIVED), wazuh_events_dropped: Number(e.DROPPED),
  window_valid: valid, alerts_per_1000_requests: Number((sd.length / (traffic.requests / 1000)).toFixed(3))
}
fs.writeFileSync(`/out/fp-measurement-${e.TAG}.json`, JSON.stringify(out, null, 2) + "\n")
console.log(JSON.stringify(out, null, 2))'
rm -f "$RESULTS/.fp-alerts-$TAG.ndjson" "$RESULTS/.fp-app-$TAG.ndjson"
