## Attack Plan -- Requête serveur forgée via l'administration (SSRF)

### Rules of engagement

Attacks are limited to the local dockerized instance.
No third-party targets, no network scanning outside scope.
Les cibles de la requête forgée sont exclusivement des services internes à la pile Docker du projet (Prometheus, Grafana, service de métadonnées simulé) ou des schémas locaux (`file://`) : aucune requête sortante vers Internet.
Compte utilisé : `admin@supportdesk.local` (le endpoint nécessite un rôle administrateur).

### Scope

`POST /admin/fetch` sur `http://localhost:3000`.

### Attack vectors

Server-Side Request Forgery (SSRF) : requête forcée vers une adresse de boucle locale, un service interne du réseau Docker, le service de métadonnées cloud simulé (`169.254.169.254`), et un schéma `file://`.

### Tools used

`curl` (en tant que client authentifié administrateur du formulaire).

### Success criteria

Le système de détection doit générer une alerte de sévérité >= 10 et identifiant de règle 100401 dans les 10 secondes suivant chaque requête forgée.

### Stop criteria

Alerte 100401 obtenue pour au moins deux cibles distinctes (interne et `file://`), ou durée maximale de 5 minutes atteinte.

### MITRE ATT&CK mapping

Targeted technique: T1190 -- Exploit Public-Facing Application.

### Validation

| Rôle | Nom | Date | Décision |
|---|---|---|---|
| Dev | Faël | 30/10/2026 | Validé |
| Cyber | Rayane | | |

- Validé côté Dev. Aucun service de métadonnées n'existe dans la pile : une requête vers `169.254.169.254` échoue après le délai de connexion de `fetch` (environ 10 s) et reste journalisée `admin_fetch` avec l'URL dans `body`, ce qui suffit à 100401.
- `file://` n'est pas pris en charge par `fetch` de Node : l'application renvoie une erreur, journalisée de la même façon. Cibles internes joignables depuis l'app : `http://prometheus:9090`, `http://grafana:3000`, `http://127.0.0.1:3000/metrics`.
- Vérifié en `wazuh-logtest` le 30/10/2026 : 100401 sur les lignes T22, T23 et T24.
