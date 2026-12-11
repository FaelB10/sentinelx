# Dashboard Wazuh : configuration et export

Référence : `CONTRACT.md` section 11.5. Livrable du sujet : « Configured Wazuh dashboard (filters by severity, timeline, event type, and source) ».

## 1. Contenu

| Fichier | Rôle |
|---|---|
| `sentinelx-dashboard.ndjson` | Export des saved objects (format d'import/export d'OpenSearch Dashboards), **source de vérité** |
| `build-dashboard.py` | Régénère le `.ndjson` après une modification (Python, sans dépendance) |
| `../scripts/import-dashboard.sh` | Importe le `.ndjson` dans le dashboard Wazuh (idempotent) |

Objets importés (préfixe `SentinelX -`) :

| Objet | Type | Exigence du sujet |
|---|---|---|
| SentinelX - Détection | Dashboard (requête `rule.groups:sentinelx`, 24 h glissantes, rafraîchi toutes les 10 s) | Assemble tout ce qui suit |
| SentinelX - filtres | Contrôles : curseur **sévérité** (`rule.level`), listes **type d'événement** (`data.event_type`), **source** (`data.source_ip`) et règle (`rule.id`) | Filtres par sévérité, type d'événement, source |
| SentinelX - chronologie par sévérité | Histogramme dans le temps (`timestamp`), empilé par `rule.level` | Timeline |
| SentinelX - alertes par sévérité | Anneau par `rule.level` | Sévérité |
| SentinelX - alertes par type d'événement | Table par `data.event_type` | Type d'événement |
| SentinelX - alertes par source | Table par `data.source_ip`, avec la sévérité maximale | Source |
| SentinelX - alertes par règle | Table `rule.id`, description, niveau | Vue par règle |
| SentinelX - alertes | Recherche : colonnes de triage (`rule.id`, `rule.level`, `rule.description`, `data.event_type`, `data.source_ip`, `data.endpoint`, `data.user_agent`, `data.request_id`) | Détail des alertes |
| SentinelX - Authentification / Attaques web / Reconnaissance / Contrôle d'accès | Recherches par famille de règles | Triage par famille |

L'index pattern `wazuh-alerts-*` (champ de temps `timestamp`) est inclus avec le même identifiant que celui de l'application Wazuh : l'import ne crée pas de doublon.

## 2. Importer (instance fraîche ou après `docker compose down -v`)

```bash
bash wazuh/scripts/import-dashboard.sh
```

Puis ouvrir `https://localhost/app/dashboards#/view/sentinelx-dashboard` (compte `admin`, mot de passe `INDEXER_PASSWORD` du `.env`). Équivalent manuel : Dashboards Management > Saved objects > Import > `sentinelx-dashboard.ndjson`, option « écraser ».

## 3. Modifier

Soit modifier `build-dashboard.py` puis `python wazuh/dashboard/build-dashboard.py && bash wazuh/scripts/import-dashboard.sh` ; soit modifier dans l'interface puis réexporter (Saved objects > cocher les objets `SentinelX -` > Export, sans les objets liés en double) et remplacer `sentinelx-dashboard.ndjson`.

## 4. Requêtes utiles pendant la démonstration

| But | Requête (barre de recherche, KQL) |
|---|---|
| Alertes significatives | `rule.groups:sentinelx and rule.level >= 7` |
| Alertes critiques | `rule.level >= 10` |
| Chaîne complète d'un attaquant (RB-06) | `data.source_ip: "203.0.113.16"` |
| Une requête précise (corrélation avec le log et Grafana) | `data.request_id: "<uuid>"` |

## État

- [x] Saved objects créés et importés dans l'instance du projet (05/11/2026, 13 objets, import réussi)
- [x] Export NDJSON versionné dans ce dossier
- [x] Agrégations vérifiées sur les alertes réelles des runbooks (sévérités 7/8/10/12, 9 types d'événement, 7 sources)
- [ ] Vérification visuelle et captures d'écran dans le navigateur (certificat auto-signé à accepter manuellement)
