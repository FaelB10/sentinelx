# Runbook -- RB-01 Force brute sur l'authentification

Référence : `attacks/attack-plans/AP-01-bruteforce.md`.

## Prérequis

- Pile applicative démarrée (`docker compose up -d --build` à la racine).
- Wazuh démarré et branché sur les logs (`docs/deployment.md`, dry-run réussi : `npm run dry-run`).
- Règles chargées : avec la pile complète, elles sont montées dans le manager (`docker restart wazuh-manager` après modification).

## Commandes

Avec `hydra` (recommandé si disponible dans l'environnement d'attaque) :

```bash
# Liste de mots de passe courts (seul Admin_123, le vrai mot de passe, n'est volontairement PAS inclus,
# pour que l'attaque reste un échec jusqu'à son terme et ne crée pas accidentellement 100103)
cat > /tmp/wordlist.txt <<WL
password
123456
Admin123
admin
P@ssw0rd
Welcome1
qwerty
letmein
changeme
Admin_1234
WL

hydra -l admin@supportdesk.local -P /tmp/wordlist.txt \
  localhost -s 3000 http-post-form \
  "/login:email=^USER^&password=^PASS^:error=1" -t 4 -f
```

Alternative sans `hydra` (boucle `curl`, même résultat pour la détection) :

```bash
for p in password 123456 Admin123 admin P@ssw0rd Welcome1 qwerty letmein changeme Admin_1234; do
  curl -s -o /dev/null -d "email=admin@supportdesk.local&password=$p" http://localhost:3000/login
  sleep 1
done
```

## Exécution automatisée

```bash
python attacks/run-scenarios.py RB-01
```

Mêmes requêtes que ci-dessus, avec une `X-Forwarded-For` dédiée ; le script attend les alertes dans l'indexer et calcule les délais.

## Observations attendues

| Étape | Attendu |
|---|---|
| Après la 1re requête | Une ligne `auth_failure` dans `app.json`, alerte Wazuh règle 100100 (niveau 7) |
| Après la 5e requête en moins de 60 s | Alerte Wazuh règle 100101 (niveau 10), `source_ip` identifiée |
| Dashboard Wazuh | Événements visibles dans la chronologie, groupés par `source_ip`, filtre `rule.id: 100101` |

## Résultat obtenu (05/11/2026)

Exécution du 05/11/2026 sur la pile complète (`docker compose up -d --wait`, Docker Desktop Windows 11), par `python attacks/run-scenarios.py` qui envoie exactement les requêtes du bloc ci-dessus avec une `X-Forwarded-For` propre au scénario. Résultats bruts : `attacks/results/scenarios-20261105T100855Z.json`. Horodatages UTC, horloge de la VM Docker (application et manager) ; délai de détection = horodatage de l'alerte (manager) − horodatage de la ligne de log.

| Élément | Valeur |
|---|---|
| `source_ip` | `203.0.113.11` (User-Agent `SentinelX-RB01/1.0`) |
| Lancement (1er échec dans `app.json`) | 10:06:42.222 |
| 1re alerte 100100 (niveau 7) | 10:06:42.249 (0,03 s après le log) |
| Alerte 100101 (niveau 10) | 10:06:47.291, déclenchée par le **5e** échec (log 10:06:46.474) |
| Délai depuis le 5e échec | 0,82 s (critère : < 60 s) |
| Dwell time (lancement → 100101) | 5,07 s, dont 4 s imposées par le `sleep 1` entre essais |
| Suite du lot | 100100 sur les échecs 6 à 9, puis une 2e alerte 100101 au **10e** échec (le compteur repart après chaque déclenchement) |
| Alertes totales | 8 × 100100, 2 × 100101 ; aucune 100103 (le bon mot de passe n'est pas dans la liste) ; aucune 100402 |
| Conformité au critère de succès de AP-01 | **Oui** |

## Nettoyage

Aucun état à nettoyer (le compte n'a pas été débloqué ni modifié ; la base est réinitialisée au redémarrage du conteneur).
