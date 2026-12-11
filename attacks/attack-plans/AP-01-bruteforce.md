## Attack Plan -- Force brute sur l'authentification

### Rules of engagement

Attacks are limited to the local dockerized instance.
No third-party targets, no network scanning outside scope.
Le compte ciblé (`admin@supportdesk.local`) est un compte de test du seed, sans impact sur des données réelles.
L'attaque est arrêtée dès que l'alerte attendue est obtenue ou après 60 tentatives, selon ce qui arrive en premier.

### Scope

`POST /login` sur `http://localhost:3000`.

### Attack vectors

Force brute sur mot de passe (liste de mots de passe contre un compte connu).

### Tools used

`hydra` (ou `curl` en boucle si `hydra` indisponible dans l'environnement).

### Success criteria

Le système de détection doit générer une alerte de sévérité >= 10 et identifiant de règle 100101 dans les 60 secondes suivant le lancement.

### Stop criteria

Alerte 100101 obtenue, ou 60 tentatives atteintes, ou durée maximale de 5 minutes atteinte.

### MITRE ATT&CK mapping

Targeted technique: T1110 -- Brute Force.

### Validation

| Rôle | Nom | Date | Décision |
|---|---|---|---|
| Dev | Faël | 30/10/2026 | Validé |
| Cyber | Rayane | | |

- Validé côté Dev : la cible, le volume (60 tentatives max) et l'arrêt sont compatibles avec l'instance locale.
- `hydra` : l'échec de connexion renvoie un 302 vers `/login?error=1` dont le corps contient `error=1` ; utiliser une condition d'échec `F=error=1` dans `http-post-form`, sinon hydra prend chaque 302 pour un succès.
- Vérifié en `wazuh-logtest` le 30/10/2026 (lot B1) : 100101 se déclenche au 5e échec de la même `source_ip` dans la fenêtre de 60 s (la ligne T01, même IP, compte dans la fenêtre car `wazuh-logtest` raisonne sur l'heure de traitement, pas sur le `timestamp` du log). Le critère « alerte 100101 en moins de 60 s » est atteignable.
