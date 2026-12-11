# Runbook -- RB-03 Traversée de chemin et énumération

Référence : `attacks/attack-plans/AP-03-traversal.md`.

## Prérequis

- Pile applicative démarrée, règles 100210, 100211, 100300, 100301, 100302, 100303 chargées.
- Session authentifiée (`jdupont@supportdesk.local` / `User_123`).
- `gobuster` installé pour la phase d'énumération (sinon, utiliser la boucle `curl` alternative).

## Commandes

### Phase 1 : traversée de chemin

```bash
BASE=http://localhost:3000
JAR=/tmp/cookies-rb03.txt
rm -f "$JAR"
curl -s -c "$JAR" -d "email=jdupont@supportdesk.local&password=User_123" "$BASE/login" -o /dev/null

# Forme décodée (query) -- doit déclencher 100210
curl -s -b "$JAR" -G "$BASE/kb/view" --data-urlencode "doc=../../../../etc/passwd" -o /dev/null

# Forme encodée dans l'URL brute -- doit déclencher 100211
curl -s -b "$JAR" "$BASE/kb/view?doc=..%2f..%2f..%2f..%2fetc%2fpasswd" -o /dev/null
```

### Phase 2 : énumération de chemins

Avec `gobuster` :

```bash
gobuster dir -u http://localhost:3000 -w /usr/share/wordlists/dirb/common.txt \
  -t 10 -b 200,301,302 -q
```

Sans `gobuster` (12 requêtes en rafale, suffisant pour dépasser le seuil de 10 en 30 s) :

```bash
BASE=http://localhost:3000
for p in admin.php .env backup.zip config phpmyadmin wp-login.php .git/config server-status api uploads old test hidden; do
  curl -s -o /dev/null -A "gobuster/3.6" "$BASE/$p"
done
```

## Exécution automatisée

```bash
python attacks/run-scenarios.py RB-03
```

Mêmes requêtes que ci-dessus, avec une `X-Forwarded-For` dédiée ; le script attend les alertes dans l'indexer et calcule les délais.

## Observations attendues

| Étape | Attendu |
|---|---|
| Traversée (query) | Alerte 100210 (niveau 10) |
| Traversée (URL brute) | Alerte 100211 (niveau 10) |
| Chaque 404 de l'énumération | Alerte 100310 (niveau 5) ; si `gobuster` est dans le User-Agent, alerte 100300 (niveau 8) également |
| Après 10 404 en moins de 30 s, même `source_ip` | Alerte 100303 (niveau 10) avec un User-Agent d'outil, 100301 sinon |

## Résultat obtenu (05/11/2026)

Exécution du 05/11/2026 sur la pile complète (`docker compose up -d --wait`, Docker Desktop Windows 11), par `python attacks/run-scenarios.py` qui envoie exactement les requêtes du bloc ci-dessus avec une `X-Forwarded-For` propre au scénario. Résultats bruts : `attacks/results/scenarios-20261105T100855Z.json`. Horodatages UTC, horloge de la VM Docker (application et manager) ; délai de détection = horodatage de l'alerte (manager) − horodatage de la ligne de log. `source_ip` : `203.0.113.13`. Phase 2 exécutée avec la boucle `curl` et le User-Agent `gobuster/3.6` (gobuster non installé sur le poste ; la détection repose sur le même User-Agent et la même rafale de 404).

| Élément | Résultat |
|---|---|
| Traversée, forme décodée (`doc=../../../../etc/passwd`) | **100210** (niveau 10), 0,84 s après le log |
| Traversée, forme encodée (`doc=..%2f..%2f...`) | **100210** (niveau 10) et non 100211 : la clé `query` est déjà décodée par l'application, 100210 la voit et l'emporte (une alerte par événement). 100211 ne se déclenche que si la traversée est dans le chemin de l'URL et pas dans `query` |
| Chaque 404 de l'énumération | **100302** (niveau 8, 404 demandée par un outil de scan) |
| Énumération (13 chemins en 0,13 s) | **100303** (niveau 10), déclenchée au 11e et au 12e chemin, 0,70 s après le log |
| Dwell time du scénario | 0,85 s |
| Conformité au critère de succès de AP-03 (amendé : 100210/100211 et 100301/100303 en moins de 30 s) | **Oui** |

Observation : les 13 requêtes arrivent dans le même lot de lecture ; `wazuh-analysisd` les traite en parallèle (plusieurs threads), l'ordre de traitement peut donc différer de l'ordre d'écriture. La règle à seuil se déclenche sur le 10e événement *traité*, ici journalisé en 11e position. Sans effet sur le délai de détection (même seconde).

## Nettoyage

Aucun état à nettoyer (requêtes en lecture seule, aucune modification de l'application).
