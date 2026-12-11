## Attack Plan -- Attaque enchaînée : compromission puis exfiltration

Bonus du sujet ("Implement a chained attack scenario: from authentication to exfiltration -- each step detected and documented"). S'appuie sur les scénarios AP-01 et AP-04 déjà validés individuellement, enchaînés en une seule séquence.

### Rules of engagement

Attacks are limited to the local dockerized instance.
No third-party targets, no network scanning outside scope.
Le compte ciblé pour la phase de compromission (`admin@supportdesk.local`) est un compte de test du seed.
Contrairement à AP-01, le mot de passe correct figure dans la liste de mots de passe testée : l'attaque doit réussir pour enchaîner sur la phase d'exfiltration.

### Scope

`POST /login`, puis `GET /tickets/:id/export` (identifiants 1 à 15) sur `http://localhost:3000`.

### Attack vectors

Phase 1 : force brute sur l'authentification jusqu'à compromission du compte.
Phase 2 : exfiltration par export en rafale de tickets appartenant à d'autres utilisateurs, avec la session compromise.

### Tools used

`curl` en boucle (ou `hydra` pour la phase 1).

### Success criteria

La chaîne complète doit produire, dans l'ordre : une alerte 100101 (brute force), une alerte 100103 (connexion réussie après brute force, niveau 12), puis une alerte 100400 (premier export d'autrui) suivie d'une alerte 100403 (exfiltration en rafale), le tout en moins de 5 minutes.

### Stop criteria

Alerte 100403 obtenue, ou 10 minutes écoulées, ou 15 tickets exportés.

### MITRE ATT&CK mapping

Targeted technique: T1110 -- Brute Force (phase 1), T1078 -- Valid Accounts (compte compromis), T1119 -- Automated Collection (phase 2).

### Validation

| Rôle | Nom | Date | Décision |
|---|---|---|---|
| Dev | Faël | 30/10/2026 | Validé |
| Cyber | Rayane | | |

- Validé côté Dev : même périmètre que AP-01 et AP-04, cible locale, volume borné (7 tentatives, 10 exports).
- `admin` n'est l'auteur d'aucun ticket du seed : chaque export de la phase 2 est journalisé `is_owner: false`, donc compte pour 100400 et 100403.
- Les échecs de connexion ne créent pas de session (`saveUninitialized: false`) : le cookie conservé par `-c` à chaque tentative est bien celui de la connexion réussie.
- Sans `X-Forwarded-For`, toutes les requêtes du runbook ont la même `source_ip` (passerelle du bridge Docker), ce qui est nécessaire à la corrélation 100103 ; le trafic de référence, qui envoie ses propres IP, ne s'y mélange pas.
- Enchaînement 100101 → 100103 vérifié en `wazuh-logtest` le 30/10/2026 (lots B1 puis B3), ainsi que 100400 → 100403 (lot B5).
