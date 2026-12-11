# Mesure des faux positifs

Référence : [CONTRACT.md](../CONTRACT.md) §13, [alert-qualification-report.md](alert-qualification-report.md). Ce document donne la **mesure brute** réalisée côté Dev ; la classification de chaque alerte et le rapport de qualification relèvent du volet Cyber.

## 1. Conditions

| Paramètre | Valeur |
|---|---|
| Fenêtre (UTC) | 2026-11-01T21:37:16 → 2026-11-01T22:07:52 (30.6 min d'horloge) |
| Script de trafic | `tests/traffic/traffic.js` v1.0.0, tag Git `traffic-v1.0` |
| Paramètres | 10 utilisateurs, 5 req/s, 1800 s, graine 42 |
| Pile | `docker-compose.yml` complet, redémarré à froid juste avant (`docker compose down` puis `up --wait`), dry-run réussi avant l'ouverture de la fenêtre |
| Règles actives | `wazuh/rules/sentinelx_rules.xml` complet (100900 désactivée) |
| Attaques pendant la fenêtre | Aucune |
| Fenêtre valide | oui (durée entre 1800 et 1900 s, débit entre 4,8 et 5,2 req/s, aucun événement perdu par Wazuh) |

## 2. Résultats

| Indicateur | Valeur |
|---|---|
| Requêtes émises par le script | 9010 |
| Débit atteint | 5.001 req/s |
| Réponses inattendues / erreurs réseau | 0 / 0 |
| Lignes écrites dans `app.json` | 9010 |
| Niveaux des lignes | INFO : 9010 |
| Événements reçus par `wazuh-analysisd` | 9051 |
| Événements perdus par `wazuh-analysisd` | 0 |
| Alertes Wazuh SupportDesk (niveau > 0) | **0** |
| Alertes Wazuh toutes sources | 0 |
| Alertes pour 1000 requêtes normales | **0.0** |

### Alertes par règle SentinelX

| Règle | Alertes |
|---|---|
| 100100 | 0 |
| 100101 | 0 |
| 100102 | 0 |
| 100103 | 0 |
| 100200 | 0 |
| 100201 | 0 |
| 100202 | 0 |
| 100210 | 0 |
| 100211 | 0 |
| 100220 | 0 |
| 100300 | 0 |
| 100301 | 0 |
| 100310 | 0 |
| 100400 | 0 |
| 100401 | 0 |
| 100403 | 0 |
| 100404 | 0 |

### Événements applicatifs de la fenêtre

| `event_type` | Lignes |
|---|---|
| `ticket_list` | 1918 |
| `ticket_view` | 1806 |
| `dashboard_view` | 1805 |
| `ticket_search` | 837 |
| `profile_view` | 567 |
| `kb_view` | 545 |
| `kb_list` | 412 |
| `ticket_export` | 298 |
| `auth_success` | 207 |
| `logout` | 197 |
| `ticket_comment` | 189 |
| `profile_update` | 181 |
| `admin_view` | 48 |

## 3. Lecture

- Aucune alerte SupportDesk sur 9010 requêtes de trafic normal : le taux de faux positifs est **0 %** (0 alerte, donc aucun faux positif à justifier).
- Le résultat n'est pas dû à une chaîne coupée : le dry-run a levé l'alerte 100100 juste avant l'ouverture de la fenêtre, et `wazuh-analysisd` a reçu les événements de la fenêtre sans en perdre.
- Le trafic de référence n'utilise ni mot de passe erroné, ni page inexistante, ni ressource d'autrui, ni motif d'attaque (`docs/traffic.md` §4) : une alerte sur cette fenêtre désignerait une règle trop large.
- Les comptages `event_type` montrent que la fenêtre couvre tous les parcours normaux, y compris l'export de ses propres tickets (`is_owner: true`) et la page d'administration pour les comptes admin.

## 4. Reproduire

```bash
git checkout traffic-v1.0 -- tests/traffic/traffic.js
docker compose down && docker compose up -d --wait
npm run dry-run
docker run --rm --network sentinelx-net -v "$PWD/tests/traffic:/traffic:ro" node:20-alpine node /traffic/traffic.js --target http://supportdesk:3000 --duration 1800 --seed 42
```

Compter ensuite les alertes du groupe `sentinelx` sur la fenêtre (dashboard Wazuh, ou `alerts.json` du manager). Résultats bruts versionnés : `tests/non-functional/results/fp-measurement.json`, `fp-alerts.json`, `fp-traffic.json`.
