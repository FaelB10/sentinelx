## Attack Plan -- Accès non autorisé aux exports de tickets (IDOR)

### Rules of engagement

Attacks are limited to the local dockerized instance.
No third-party targets, no network scanning outside scope.
Seuls des tickets du jeu de données de seed sont ciblés (identifiants 1 à 39).
Compte utilisé : `jdupont@supportdesk.local`, qui n'est propriétaire que des tickets qu'il a créés.

### Scope

`GET /tickets/:id/export` sur `http://localhost:3000`.

### Attack vectors

Référence directe non sécurisée à un objet (IDOR) : énumération des identifiants de tickets appartenant à d'autres utilisateurs.

### Tools used

`curl` en boucle sur une plage d'identifiants.

### Success criteria

Le système de détection doit générer une alerte de sévérité >= 7 et identifiant de règle 100400 dès le premier export d'un ticket n'appartenant pas à `jdupont`, puis une alerte de sévérité >= 10 et identifiant de règle 100403 après 5 exports de ce type en 60 secondes.

### Stop criteria

Alerte 100403 obtenue, ou 10 tickets exportés, ou durée maximale de 3 minutes atteinte.

### MITRE ATT&CK mapping

Targeted technique: T1190 -- Exploit Public-Facing Application (accès initial) et T1119 -- Automated Collection (exports en rafale).

### Validation

| Rôle | Nom | Date | Décision |
|---|---|---|---|
| Dev | Faël | 30/10/2026 | Validé |
| Cyber | Rayane | | |

- Validé côté Dev. Le seed compte 42 tickets (la plage 1 à 39 du plan est donc valide) ; `jdupont` (id 2) est l'auteur des tickets 1, 2, 4, 6, 8 et 10 : tout autre identifiant produit `is_owner: false`.
- Vérifié en `wazuh-logtest` le 30/10/2026 (lot B5) : 100400 à chaque export d'autrui, 100403 au 5e export en moins de 60 s.
