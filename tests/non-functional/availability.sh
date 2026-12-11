#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
ROOT="$(pwd)"
RESULTS="$ROOT/tests/non-functional/results"
OUT="$RESULTS/availability.json"
TRAFFIC_DURATION="${TRAFFIC_DURATION:-150}"
APP_SERVICES="supportdesk prometheus grafana"
mkdir -p "$RESULTS"

now() { date +%s.%N; }
elapsed() { awk -v a="$1" -v b="$2" 'BEGIN { printf "%.1f", b - a }'; }

wait_for() {
  local description="$1" command="$2" limit="${3:-180}" start
  start=$(now)
  until eval "$command" >/dev/null 2>&1; do
    if awk -v s="$start" -v n="$(now)" -v l="$limit" 'BEGIN { exit !(n - s > l) }'; then
      echo "timeout waiting for $description" >&2
      return 1
    fi
    sleep 0.2
  done
}

app_healthy='[ "$(docker inspect -f "{{.State.Health.Status}}" supportdesk)" = healthy ]'
app_responds='curl -sf http://localhost:3000/health'
prometheus_up='curl -s "http://localhost:9090/api/v1/query?query=up%7Bjob%3D%22supportdesk%22%7D" | grep -q "\"1\"\]"'
grafana_up='curl -sf http://localhost:3001/api/health'
log_lines() { docker exec supportdesk sh -c 'wc -l < /var/log/app/app.json' | tr -d ' '; }

echo "[1/4] cold start"
docker compose rm -sf $APP_SERVICES >/dev/null 2>&1 || true
docker compose build -q supportdesk
t0=$(now)
docker compose up -d $APP_SERVICES >/dev/null 2>&1
wait_for "supportdesk http" "$app_responds"
t_app=$(now)
wait_for "supportdesk healthy" "$app_healthy"
t_healthy=$(now)
wait_for "grafana" "$grafana_up"
t_grafana=$(now)
wait_for "prometheus scrape" "$prometheus_up"
t_prom=$(now)
echo "  app responds after $(elapsed "$t0" "$t_app")s, healthy after $(elapsed "$t0" "$t_healthy")s, grafana $(elapsed "$t0" "$t_grafana")s, first scrape $(elapsed "$t0" "$t_prom")s"

echo "[2/4] reference traffic in background (${TRAFFIC_DURATION}s)"
docker rm -f sentinelx-traffic >/dev/null 2>&1 || true
docker run -d --name sentinelx-traffic --network sentinelx-net \
  -v "$ROOT/tests/traffic:/traffic:ro" -v "$RESULTS:/out" \
  node:20-alpine node /traffic/traffic.js --target http://supportdesk:3000 --rate 5 \
  --duration "$TRAFFIC_DURATION" --report /out/availability-traffic.json --quiet >/dev/null
sleep 30

echo "[3/4] disruptions"
lines_before=$(log_lines)
t_restart=$(now)
docker restart supportdesk >/dev/null
wait_for "restart" "$app_responds" 60
restart_downtime=$(elapsed "$t_restart" "$(now)")
echo "  docker restart: back after ${restart_downtime}s"
sleep 30
t_recreate=$(now)
docker compose up -d --force-recreate --no-deps supportdesk >/dev/null 2>&1
wait_for "recreate" "$app_responds" 60
recreate_downtime=$(elapsed "$t_recreate" "$(now)")
echo "  container recreate: back after ${recreate_downtime}s"

echo "[4/4] waiting for traffic to finish"
docker wait sentinelx-traffic >/dev/null
docker rm sentinelx-traffic >/dev/null
sleep 2
lines_after=$(log_lines)
wait_for "prometheus scrape after disruptions" "$prometheus_up" 60
prometheus_after=ok

traffic_summary=$(node -e '
const r = require(process.argv[1]);
const recovered = r.outages.every(o => o.recovered);
console.log(JSON.stringify({ requests: r.requests, achieved_rate: r.achieved_rate, unexpected: r.unexpected.length, network_errors: r.networkErrors, session_lost: r.sessionLost, outages: r.outages.length, all_recovered: recovered }));
' "$RESULTS/availability-traffic.json" 2>/dev/null || docker run --rm -v "$RESULTS:/out" node:20-alpine node -e '
const r = require("/out/availability-traffic.json");
const recovered = r.outages.every(o => o.recovered);
console.log(JSON.stringify({ requests: r.requests, achieved_rate: r.achieved_rate, unexpected: r.unexpected.length, network_errors: r.networkErrors, session_lost: r.sessionLost, outages: r.outages.length, all_recovered: recovered }));
')

cat > "$OUT" <<EOF
{
  "date": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "cold_start_s": { "app_responds": $(elapsed "$t0" "$t_app"), "app_healthy": $(elapsed "$t0" "$t_healthy"), "grafana": $(elapsed "$t0" "$t_grafana"), "first_prometheus_scrape": $(elapsed "$t0" "$t_prom") },
  "restart_downtime_s": $restart_downtime,
  "recreate_downtime_s": $recreate_downtime,
  "log_lines_before_disruptions": $lines_before,
  "log_lines_after_disruptions": $lines_after,
  "logs_persisted": $([ "$lines_after" -gt "$lines_before" ] && echo true || echo false),
  "prometheus_scraping_after": "$prometheus_after",
  "traffic": $traffic_summary
}
EOF
cat "$OUT"
