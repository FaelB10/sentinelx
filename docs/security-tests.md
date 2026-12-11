# Tests de sécurité (volet Cyber)

Référence : `CONTRACT.md` section 14.3. Complète les tests de performance et de disponibilité du Dev.

## 1. Absence de secrets dans les logs et les règles

| Test | Procédure | Résultat attendu |
|---|---|---|
| Mot de passe en clair | `grep -i "Admin_123\|User_123\|Help_123" app.json` sur un export de logs après plusieurs connexions, échouées et réussies | Aucune occurrence : le champ `password` est masqué (`[REDACTED]`) |
| Clé sensible dans une règle | `grep -ri "password\|secret\|api.key" wazuh/rules/sentinelx_rules.xml wazuh/config/` | Aucune occurrence |
| Identifiants Wazuh par défaut | Vérifier que `wazuh-docker/single-node/.env` (ou équivalent) ne contient plus les mots de passe par défaut avant la démonstration | Mots de passe changés |

## 2. Respect du périmètre des attaques

| Test | Procédure | Résultat attendu |
|---|---|---|
| Aucune cible tierce | Relecture de chaque runbook (`attacks/runbooks/`) avant exécution | Toutes les commandes ciblent `localhost` / le réseau Docker du projet |
| Aucun scan hors périmètre | Vérifier les options de `gobuster`/`nmap` utilisées (adresse cible, limite de requêtes) | Cible unique `localhost:3000`, aucune option de scan réseau externe |

## 3. Robustesse des règles face à l'évasion (lié au bonus "fly under the radar")

| Test | Procédure | Résultat attendu |
|---|---|---|
| Rotation d'IP pendant un brute force | Rejouer RB-01 en changeant `X-Forwarded-For` à chaque requête | Sans la règle 100402 : aucune alerte 100101 déclenchée (limite documentée). Avec 100402 active : alerte obtenue |
| Ralentissement du brute force | Rejouer RB-01 avec un délai de 15 s entre chaque tentative | Aucune alerte 100101 (hors fenêtre de 60 s) : limite à documenter dans `docs/detection.md` |
| Encodage du payload SQL | Rejouer une partie de RB-02 avec un commentaire inline (`/**/`) au lieu d'espaces | À observer : si la règle ne se déclenche plus, documenter et durcir le motif |

## 4. Contrôle d'accès

| Test | Procédure | Résultat attendu |
|---|---|---|
| Accès à `/admin` sans rôle administrateur | Connexion avec `jdupont@supportdesk.local`, puis `GET /admin` | Réponse 403, alerte 100404 |
| Accès à `/admin` sans authentification | `GET /admin` sans cookie de session | Redirection vers `/login`, événement `unauthenticated_access` journalisé (pas d'alerte dédiée pour le moment) |

## Résultats

À consigner au fil des exécutions, avec date, résultat obtenu et écart éventuel par rapport à l'attendu.
