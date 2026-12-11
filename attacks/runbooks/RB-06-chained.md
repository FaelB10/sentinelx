# Runbook -- RB-06 Attaque enchaînée : compromission puis exfiltration

Référence : `attacks/attack-plans/AP-06-chained.md`. Combine RB-01 et RB-04 en une seule séquence ininterrompue, pour démontrer la corrélation des règles 100103 et 100403.

## Prérequis

- Toutes les règles chargées, en particulier 100101, 100103, 100400, 100403.
- Wazuh branché sur les logs réels de l'application.

## Commandes

```bash
BASE=http://localhost:3000
JAR=/tmp/cookies-rb06.txt
rm -f "$JAR"

# ---- Phase 1 : compromission par force brute ----
# Le mot de passe correct (Admin_123) est volontairement inclus en dernière position,
# pour que l'attaque se solde par un succès et déclenche la corrélation 100103.
for p in password 123456 Admin123 Welcome1 qwerty letmein Admin_123; do
  curl -s -o /dev/null -c "$JAR" -d "email=admin@supportdesk.local&password=$p" "$BASE/login"
  sleep 1
done

# Vérifier que la session est bien celle de admin (facultatif, pour contrôle)
curl -s -b "$JAR" -o /dev/null -w "Dashboard: %{http_code}\n" "$BASE/dashboard"

# ---- Phase 2 : exfiltration en rafale avec la session compromise ----
for id in 3 5 7 8 9 11 12 13 14 15; do
  curl -s -b "$JAR" -o /dev/null "$BASE/tickets/$id/export"
done
```

## Exécution automatisée

```bash
python attacks/run-scenarios.py RB-06
```

Mêmes requêtes que ci-dessus, avec une `X-Forwarded-For` dédiée ; le script attend les alertes dans l'indexer et calcule les délais.

## Observations attendues, dans l'ordre

| Étape | Attendu |
|---|---|
| Échecs 1 à 5 (phase 1) | Événements `auth_failure`, puis alerte 100101 après le 5e |
| Échec 6 | Événement `auth_failure` supplémentaire (le seuil reste franchi) |
| Succès (7e tentative, `Admin_123`) | Événement `auth_success`, alerte 100103 (niveau 12) car un succès suit une alerte du groupe `sentinelx_bruteforce` pour la même `source_ip` dans les 5 minutes |
| Exports 1 à 4 (phase 2) | Alerte 100400 à chaque export d'un ticket n'appartenant pas à `admin` |
| Export 5 et suivants | Alerte 100403 (niveau 10) après 5 exports d'autrui en moins de 60 s |

## Résultat obtenu (05/11/2026)

Exécution du 05/11/2026 sur la pile complète (`docker compose up -d --wait`, Docker Desktop Windows 11), par `python attacks/run-scenarios.py` qui envoie exactement les requêtes du bloc ci-dessus avec une `X-Forwarded-For` propre au scénario. Résultats bruts : `attacks/results/scenarios-20261105T100855Z.json`. Horodatages UTC, horloge de la VM Docker (application et manager) ; délai de détection = horodatage de l'alerte (manager) − horodatage de la ligne de log. `source_ip` : `203.0.113.16`. Chronologie complète : `docs/incident-timeline-template.md`.

| Alerte | Horodatage (alerte) | Détail |
|---|---|---|
| 100100 (7) | 10:08:34.004 | 1er échec, 0,43 s après le log |
| 100101 (10) | 10:08:38.009 | 5e échec, 0,17 s après le log |
| 100103 (12) | 10:08:40.009 | Succès (`Admin_123`), **0,05 s** après la connexion réussie |
| 100400 (7) | 10:08:42.010 | 1er export d'autrui (ticket 3), 0,96 s après le log |
| 100403 (10) | 10:08:42.010 | 5e export d'autrui (ticket 9), puis à nouveau au 9e (ticket 14) |

- Nombre d'exports avant déclenchement de 100403 : 5 (seuil). Lors d'une première exécution, 100403 était portée par le 8e export : les 10 exports arrivent dans le même lot (0,1 s) et sont traités en parallèle par `wazuh-analysisd` (voir RB-03, RB-04).
- Dwell time de la chaîne complète (1er échec → 1re alerte d'exfiltration) : **8,4 s**, dont 6 s dues au rythme d'une tentative par seconde.
- Chaîne complète reconstituée dans le dashboard (filtre `data.source_ip: 203.0.113.16`) : **Oui**, 17 alertes (5 × 100100, 100101, 100103, 8 × 100400, 2 × 100403).

## Lien avec la chronologie d'incident

Ce runbook est le scénario de référence pour remplir `docs/incident-timeline-template.md` : les quatre alertes partagent la même `source_ip`, ce qui permet de reconstituer la chaîne complète dans le dashboard Wazuh par un simple filtre.

## Nettoyage

Aucun état à nettoyer (export en lecture seule ; la base est réinitialisée au redémarrage du conteneur).
