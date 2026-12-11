# Runbook -- RB-02 Injection SQL

Référence : `attacks/attack-plans/AP-02-sqli.md`.

## Prérequis

- Pile applicative démarrée, règles 100200, 100201, 100202 chargées.
- Session authentifiée (`jdupont@supportdesk.local` / `User_123`).

## Commandes

```bash
BASE=http://localhost:3000
JAR=/tmp/cookies-rb02.txt
rm -f "$JAR"

# Connexion
curl -s -c "$JAR" -d "email=jdupont@supportdesk.local&password=User_123" "$BASE/login" -o /dev/null

# 1. Tautologie dans le paramètre de filtre (query) -- doit déclencher 100200
curl -s -b "$JAR" -G "$BASE/tickets" --data-urlencode "status=open' OR '1'='1" -o /dev/null

# 2. UNION SELECT dans le paramètre de filtre -- doit déclencher 100200
curl -s -b "$JAR" -G "$BASE/tickets" --data-urlencode "status=x' UNION SELECT 1,2,3,4,5,6,7,8--" -o /dev/null

# 3. Tautologie dans le corps de la recherche -- doit déclencher 100201
curl -s -b "$JAR" -d "search=printer' OR '1'='1" "$BASE/tickets/search" -o /dev/null

# 4. Requête provoquant une erreur serveur (apostrophe non fermée) -- doit déclencher 100202
curl -s -b "$JAR" -G "$BASE/tickets" --data-urlencode "status='" -o /dev/null
```

## Exécution automatisée

```bash
python attacks/run-scenarios.py RB-02
```

Mêmes requêtes que ci-dessus, avec une `X-Forwarded-For` dédiée ; le script attend les alertes dans l'indexer et calcule les délais.

## Observations attendues

| Étape | Requête | Règle attendue | Niveau |
|---|---|---|---|
| 1 | `status=open' OR '1'='1` | 100200 | 10 |
| 2 | `status=x' UNION SELECT ...` | 100200 | 10 |
| 3 | `search=printer' OR '1'='1` | 100201 | 10 |
| 4 | `status='` (erreur serveur) | 100202 | 10 |

Pour l'étape 4, vérifier dans `app.json` que l'événement est bien `server_error` avec un `message` contenant une erreur SQLite (`unrecognized token`, `near "'"`, etc.) ; sinon, ajuster le motif de 100202 avec le message réel observé.

## Résultat obtenu (05/11/2026)

Exécution du 05/11/2026 sur la pile complète (`docker compose up -d --wait`, Docker Desktop Windows 11), par `python attacks/run-scenarios.py` qui envoie exactement les requêtes du bloc ci-dessus avec une `X-Forwarded-For` propre au scénario. Résultats bruts : `attacks/results/scenarios-20261105T100855Z.json`. Horodatages UTC, horloge de la VM Docker (application et manager) ; délai de détection = horodatage de l'alerte (manager) − horodatage de la ligne de log. `source_ip` : `203.0.113.12`.

| Étape | Événement applicatif | Alerte obtenue | Règle | Délai | Conforme |
|---|---|---|---|---|---|
| 1 | `ticket_list` (200), log 10:07:06.998 | Injection SQL dans les paramètres d'URL | 100200 (10) | 0,98 s | Oui |
| 2 | `server_error` (500), log 10:07:07.005 | Injection SQL dans les paramètres d'URL | 100200 (10) | 0,97 s | Oui |
| 3 | `ticket_search` (200), log 10:07:07.010 | Injection SQL dans le corps | 100201 (10) | 0,96 s | Oui |
| 4 | `server_error` (500), log 10:07:07.032 | Erreur SQL côté serveur | 100202 (10) | 0,94 s | Oui |

Observations :
- L'étape 2 (`UNION SELECT`) provoque elle aussi une erreur 500 (nombre de colonnes incorrect) : l'événement est un `server_error`, mais c'est 100200 (motif dans `query`) qui l'emporte, Wazuh n'émettant qu'une alerte par événement.
- L'étape 4 produit bien un `server_error` dont le `message` contient une erreur SQLite : le motif de 100202 n'a pas eu besoin d'être ajusté.
- Dwell time du scénario : 1,0 s (lancement → première alerte).

## Nettoyage

Aucun état à nettoyer (requêtes en lecture seule).
