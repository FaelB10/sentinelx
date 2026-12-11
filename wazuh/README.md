# Wazuh : détection SentinelX

| Chemin | Contenu |
|---|---|
| `rules/sentinelx_rules.xml` | Règles personnalisées (plages 100100 à 100999) |
| `decoders/` | Décodeurs personnalisés (vide : le décodeur JSON natif suffit pour l'instant) |
| `config/docker-compose.override.yml` | Montage du volume `sentinelx-app-logs` dans le manager (à copier dans `wazuh-docker/single-node/`) |
| `config/ossec-localfile.xml` | Fragment `localfile` JSON à ajouter à la configuration du manager |
| `scripts/deploy-rules.sh` | Copie des règles dans le manager, test de syntaxe, rechargement |
| `samples/rules-test-lines.jsonl` | 59 lignes de test pour `wazuh-logtest` (cas dans `docs/detection.md`) |
| `dashboard/` | Export du dashboard Wazuh configuré (étape 3) |

Procédure complète : `docs/wazuh-setup.md`. Logique des règles et tests : `docs/detection.md`.
