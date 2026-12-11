## Attack Plan -- Traversée de chemin et énumération de chemins

### Rules of engagement

Attacks are limited to the local dockerized instance.
No third-party targets, no network scanning outside scope.
L'énumération de chemins (`gobuster`) est limitée à `http://localhost:3000` avec une liste de mots restreinte (moins de 200 entrées) pour ne pas saturer l'application.
Compte utilisé : `jdupont@supportdesk.local`.

### Scope

`GET /kb/view` (paramètre `doc`) et l'arborescence de `http://localhost:3000` (énumération) sur `http://localhost:3000`.

### Attack vectors

Traversée de chemin (lecture de fichiers hors de `public/kb/`) et énumération de chemins (scan de répertoires/fichiers).

### Tools used

`curl` (traversal), `gobuster dir` (énumération).

### Success criteria

Le système de détection doit générer une alerte de sévérité >= 10 avec un identifiant de règle parmi 100210, 100211 (traversal) ou 100301 / 100303 (énumération, 100303 si l'outil s'annonce dans son User-Agent), dans les 30 secondes suivant le lancement de chaque phase.

### Stop criteria

Alertes 100210/100211 et 100301 (ou 100303) toutes deux obtenues, ou durée maximale de 10 minutes atteinte.

### MITRE ATT&CK mapping

Targeted technique: T1190 -- Exploit Public-Facing Application (traversal) et T1595.003 -- Wordlist Scanning (énumération).

### Validation

| Rôle | Nom | Date | Décision |
|---|---|---|---|
| Dev | Faël | 30/10/2026 | Validé |
| Cyber | Rayane | | |

- Validé côté Dev, avec une réserve sur le critère de succès de l'énumération.
- Réserve : en `wazuh-logtest` (lot B4, 30/10/2026), une rafale de 404 avec le User-Agent `gobuster` déclenche 100300 à chaque requête, mais **jamais 100301** : Wazuh n'attribue qu'une règle par événement, donc ces événements ne comptent pas comme 100310 et la règle à seuil ne s'arme pas. Tant que ce point n'est pas corrigé côté règles, le critère « 100301 en moins de 30 s » ne sera pas atteint avec gobuster par défaut (il l'est avec un User-Agent banal).
- **Corrigé le 05/11/2026 (Cyber)** : 100300 exclut désormais les 404 ; les 404 d'un scanner sont classées 100302 et comptées par la nouvelle règle 100303 (10 en 30 s, niveau 10). Lot B4 rejoué : 100303 à la 10e 404. Critère de succès amendé en conséquence (100301 ou 100303).
- `/kb/view` nécessite une session : lancer la traversée avec le cookie de `jdupont`. `GET /kb/view?doc=../../../../etc/passwd` renvoie 200 dans le conteneur (le fichier existe).
