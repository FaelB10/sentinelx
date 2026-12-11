# Mesure du temps de détection (dwell time)

Bonus du sujet ("Measure the detection time (dwell time) for each scenario"). Le temps de détection est la durée entre le début de l'attaque et l'apparition de l'alerte correspondante dans Wazuh.

## Définitions

| Horodatage | Source |
|---|---|
| `t_debut` | Horodatage de la première requête de l'attaque, mesuré côté client (horloge du poste qui lance le runbook) |
| `t_log` | Champ `timestamp` du premier événement pertinent dans `app.json` |
| `t_alerte` | Horodatage de l'alerte Wazuh correspondante (dashboard, ou `alerts.json` du manager) |

| Métrique | Calcul |
|---|---|
| Latence d'instrumentation | `t_log - t_debut` |
| Latence de détection | `t_alerte - t_log` |
| Dwell time total | `t_alerte - t_debut` |

## Procédure

1. Synchroniser les horloges (client d'attaque, conteneur `supportdesk`, conteneur `wazuh.manager`) : toutes en UTC (`CONTRACT.md` section 6), vérifier avec `date -u` sur chaque machine/conteneur avant la mesure.
2. Avant de lancer un runbook, noter `t_debut` (`date -u +%Y-%m-%dT%H:%M:%S.%3NZ`).
3. Exécuter le runbook.
4. Relever `t_log` : première ligne pertinente dans `app.json` (`docker exec supportdesk tail -f /var/log/app/app.json`, ou filtrer par `request_id`/`event_type`).
5. Relever `t_alerte` : horodatage de l'alerte dans le dashboard Wazuh (colonne `timestamp`), filtrée par `rule.id`.
6. Calculer les trois métriques et consigner dans le tableau ci-dessous.

## Tableau de résultats (05/11/2026)

Mesure automatisée : `python attacks/run-scenarios.py` (résultats bruts `attacks/results/scenarios-20261105T100855Z.json`). Pile complète sous Docker Desktop Windows 11, sans autre charge.

Écart à la procédure manuelle : l'horloge de la VM Docker Desktop dérive de celle de Windows (de −0,05 à −0,75 s mesurés pendant la session), ce qui rend `t_debut` côté client inexploitable à la milliseconde. Les durées sont donc calculées sur l'horloge de la VM, commune à l'application et au manager : `t_debut` = horodatage du **premier événement du scénario** dans `app.json`. La latence d'instrumentation (client → log) n'est pas mesurable dans ces conditions ; elle est inférieure à la durée d'une requête (quelques millisecondes, `duration_ms` dans les logs).

| Scénario | Règle de référence | t_debut (1er log) | t_log (événement déclencheur) | t_alerte | Latence détection | Dwell time total |
|---|---|---|---|---|---|---|
| AP-01 brute force | 100101 | 10:06:42.222 | 10:06:46.474 (5e échec) | 10:06:47.291 | 0,82 s | 5,07 s |
| AP-02 injection SQL | 100200 | 10:07:06.969 | 10:07:06.998 | 10:07:07.974 | 0,98 s | 1,01 s |
| AP-03 traversée de chemin | 100210 | 10:07:29.804 | 10:07:29.820 | 10:07:30.658 | 0,84 s | 0,85 s |
| AP-03 énumération | 100303 | 10:07:29.804 | 10:07:29.960 | 10:07:30.658 | 0,70 s | 0,85 s |
| AP-04 IDOR | 100400 | 10:07:52.803 | 10:07:52.856 | 10:07:53.309 | 0,45 s | 0,51 s |
| AP-04 exfiltration | 100403 | 10:07:52.803 | 10:07:52.840 | 10:07:53.309 | 0,47 s | 0,51 s |
| AP-05 SSRF | 100401 | 10:08:08.414 | 10:08:08.425 | 10:08:09.322 | 0,90 s | 0,91 s |
| AP-06 compromission | 100103 | 10:08:33.577 | 10:08:39.961 (succès) | 10:08:40.009 | 0,05 s | 6,43 s |
| AP-06 exfiltration | 100403 | 10:08:33.577 | 10:08:41.097 (5e export) | 10:08:42.010 | 0,91 s | 8,43 s |

Synthèse :
- **Latence de détection** (log → alerte) : 0,05 à 0,98 s, médiane 0,8 s. Elle correspond à la lecture du fichier par `logcollector`, qui relit `app.json` par cycles d'environ une seconde : les événements d'une même seconde sortent ensemble (même `t_alerte`).
- **Dwell time** : moins d'une seconde pour les règles unitaires ; pour les règles à seuil, il est dominé par le rythme de l'attaquant (AP-01 : 4 s d'attente imposée par le `sleep 1` du runbook avant le 5e échec).
- Tous les critères des Attack Plans (alerte en moins de 10 s à 5 min selon le plan) sont respectés, avec une marge d'au moins un ordre de grandeur.
- Lors d'une rafale traitée en un seul lot, `wazuh-analysisd` évalue les événements en parallèle : l'alerte d'une règle à seuil peut être portée par un autre événement que le N-ième journalisé (constaté sur AP-03 et AP-04). Le délai n'en est pas affecté.

## Interprétation

- Une **latence d'instrumentation** élevée indique un problème d'écriture ou de buffering côté application (vérifier `middleware/logger.js`, l'écriture non bloquante).
- Une **latence de détection** élevée indique un délai côté Wazuh (fréquence de lecture du `localfile`, charge du manager).
- Le **dwell time total** des règles à seuil est structurellement plus long (il dépend de `frequency`/`timeframe`) : à comparer au délai annoncé dans le critère de succès de chaque Attack Plan, pas entre scénarios de nature différente.
