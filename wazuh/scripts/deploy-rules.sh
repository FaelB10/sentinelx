#!/usr/bin/env bash
# Déploie wazuh/rules/sentinelx_rules.xml dans le manager Wazuh (compose mono-nœud),
# vérifie la syntaxe puis recharge le manager.
#
# Usage : WAZUH_DIR=/chemin/vers/wazuh-docker/single-node ./wazuh/scripts/deploy-rules.sh
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WAZUH_DIR="${WAZUH_DIR:?Définir WAZUH_DIR avec le chemin de wazuh-docker/single-node}"
SRC="$REPO/wazuh/rules/sentinelx_rules.xml"
DEST="/var/ossec/etc/rules/sentinelx_rules.xml"
REF="/var/ossec/etc/rules/local_rules.xml"

[ -f "$SRC" ] || { echo "Fichier introuvable : $SRC" >&2; exit 1; }
cd "$WAZUH_DIR"

echo "[1/4] Copie des règles dans le manager"
docker compose cp "$SRC" "wazuh.manager:$DEST"

echo "[2/4] Propriétaire et droits identiques à local_rules.xml"
docker compose exec -T wazuh.manager chown --reference="$REF" "$DEST"
docker compose exec -T wazuh.manager chmod --reference="$REF" "$DEST"

echo "[3/4] Test de la configuration et des règles"
docker compose exec -T wazuh.manager /var/ossec/bin/wazuh-analysisd -t

echo "[4/4] Rechargement du manager"
docker compose exec -T wazuh.manager /var/ossec/bin/wazuh-control restart

echo "Règles SentinelX déployées."
