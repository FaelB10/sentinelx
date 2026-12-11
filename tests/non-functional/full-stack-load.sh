#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
ROOT="$(pwd)"
RESULTS="$ROOT/tests/non-functional/results"
OUT="$RESULTS/full-stack-load.json"
RATE="${LOAD_RATE:-100}"
DURATION="${LOAD_DURATION:-180}"
mkdir -p "$RESULTS"

state() { docker exec wazuh-manager sh -c "grep -E '^$1=' /var/ossec/var/run/wazuh-analysisd.state" | cut -d"'" -f2; }
app_lines() { docker exec supportdesk sh -c 'wc -l < /var/log/app/app.json' | tr -d ' '; }
alert_lines() { docker exec wazuh-manager sh -c 'wc -l < /var/ossec/logs/alerts/alerts.json' | tr -d ' '; }
scrape_ok() { curl -s "http://localhost:9090/api/v1/query?query=up%7Bjob%3D%22supportdesk%22%7D" | grep -q '"1"\]'; }

docker compose ps --format '{{.Name}} {{.Health}}' | grep -vE ' healthy$' && { echo "stack not healthy" >&2; exit 1; } || true

received_before=$(state events_received)
dropped_before=$(state events_dropped)
lines_before=$(app_lines)
alerts_before=$(alert_lines)
started=$(date -u +%Y-%m-%dT%H:%M:%SZ)
echo "load: ${RATE} req/s for ${DURATION}s on the full stack"

scrapes=0
scrape_failures=0
docker run -d --rm --name sentinelx-load --network sentinelx-net -v "$ROOT/tests/traffic:/traffic:ro" -v "$RESULTS:/out" \
  node:20-alpine node /traffic/traffic.js --target http://supportdesk:3000 --rate "$RATE" --duration "$DURATION" \
  --report /out/full-stack-load-traffic.json --quiet >/dev/null
while docker ps --format '{{.Names}}' | grep -q '^sentinelx-load$'; do
  scrapes=$((scrapes + 1))
  scrape_ok || scrape_failures=$((scrape_failures + 1))
  sleep 15
done

sleep 20
lines_after=$(app_lines)
received_after=$(state events_received)
dropped_after=$(state events_dropped)
supportdesk_alerts=$(docker exec wazuh-manager sh -c "tail -n +$((alerts_before + 1)) /var/ossec/logs/alerts/alerts.json" | grep -c '"service":"supportdesk"' || true)
traffic=$(docker run --rm -v "$RESULTS:/out" node:20-alpine node -e '
const r = require("/out/full-stack-load-traffic.json");
console.log(JSON.stringify({ requests: r.requests, achieved_rate: r.achieved_rate, unexpected: r.unexpected.length, network_errors: r.networkErrors }));')

cat > "$OUT" <<EOF
{
  "date": "$started",
  "target_rate": $RATE,
  "duration_s": $DURATION,
  "traffic": $traffic,
  "app_log_lines": $((lines_after - lines_before)),
  "wazuh_events_received": $((received_after - received_before)),
  "wazuh_events_dropped": $((dropped_after - dropped_before)),
  "supportdesk_alerts": $supportdesk_alerts,
  "prometheus_scrape_checks": $scrapes,
  "prometheus_scrape_failures": $scrape_failures
}
EOF
cat "$OUT"
