#!/usr/bin/env bash
# Importe le dashboard SentinelX (wazuh/dashboard/sentinelx-dashboard.ndjson) dans le dashboard Wazuh.
# Idempotent : les objets existants sont écrasés (overwrite=true).
#
# Usage : bash wazuh/scripts/import-dashboard.sh
# Variables : DASHBOARD_URL (https://localhost), DASHBOARD_USER (admin), INDEXER_PASSWORD (.env)
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -f .env ] && set -a && . ./.env && set +a
URL="${DASHBOARD_URL:-https://localhost}"
USER_NAME="${DASHBOARD_USER:-admin}"
PASS="${INDEXER_PASSWORD:-SecretPassword}"

curl -sk -u "$USER_NAME:$PASS" -H 'osd-xsrf: true' \
  -X POST "$URL/api/saved_objects/_import?overwrite=true" \
  --form file=@wazuh/dashboard/sentinelx-dashboard.ndjson
echo
echo "Ouvrir : $URL/app/dashboards#/view/sentinelx-dashboard"
