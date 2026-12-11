## Attack Plan -- Injection SQL sur la recherche et le filtrage de tickets

### Rules of engagement

Attacks are limited to the local dockerized instance.
No third-party targets, no network scanning outside scope.
Les requêtes utilisent uniquement des opérateurs SQL de lecture (pas de `DROP`/`DELETE` contre la base de test), sauf au point 3 ci-dessous qui reste volontairement non destructeur (`UNION SELECT`).
Compte utilisé : `jdupont@supportdesk.local` (utilisateur standard), pour vérifier que l'injection ne nécessite pas de droits administrateur.

### Scope

`GET /tickets` (paramètre `status`) et `POST /tickets/search` (paramètre `search`) sur `http://localhost:3000`.

### Attack vectors

Injection SQL : tautologie (`' OR '1'='1`), `UNION SELECT`, commentaire SQL, requête provoquant une erreur serveur.

### Tools used

`curl`, `sqlmap` (en option, avec `--batch --level=2 --risk=1`, limité à l'instance locale).

### Success criteria

Le système de détection doit générer une alerte de sévérité >= 10 avec un identifiant de règle parmi 100200, 100201 ou 100202, dans les 10 secondes suivant chaque requête.

### Stop criteria

Au moins une alerte obtenue pour chacun des trois vecteurs testés (query, body, erreur serveur), ou durée maximale de 10 minutes atteinte.

### MITRE ATT&CK mapping

Targeted technique: T1190 -- Exploit Public-Facing Application.

### Validation

| Rôle | Nom | Date | Décision |
|---|---|---|---|
| Dev | Faël | 30/10/2026 | Validé |
| Cyber | Rayane | | |

- Validé côté Dev : vecteurs en lecture seule, compte standard, cible locale.
- Les trois vecteurs sont bien journalisés : payload décodé dans `query` (`GET /tickets`), dans `body` (`POST /tickets/search`), et `server_error` avec le message SQLite dans `message` quand la requête casse.
- Vérifié en `wazuh-logtest` le 30/10/2026 : 100200, 100201 et 100202 se déclenchent (lignes T04, T06, T08). `sqlmap` produit beaucoup de 500 : la consommation du budget d'erreur est visible dans Grafana (SLO de disponibilité).
