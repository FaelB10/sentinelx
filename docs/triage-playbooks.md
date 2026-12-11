# Playbooks de triage par règle

Bonus du sujet ("Write a triage sheet (alert triage playbook) for each custom rule"). Destiné à quiconque consulte le dashboard Wazuh pendant la démonstration ou en exploitation : que faire à la réception de chaque alerte, dans l'ordre.

Format par règle : **Lire** (quoi vérifier en premier), **Confirmer** (comment distinguer vrai et faux positif), **Agir** (réponse immédiate recommandée dans le contexte du projet), **Si faux positif** (quoi faire).

## 100100 -- Échec d'authentification (niveau 7)

- **Lire** : `data.source_ip`, `data.login_identifier`, `data.message` (`unknown_user` ou `invalid_password`).
- **Confirmer** : un événement isolé est généralement bénin (faute de frappe). Vérifier s'il y en a d'autres de la même source dans les minutes qui suivent (risque de 100101/100102).
- **Agir** : aucune action immédiate pour un événement isolé ; surveiller.
- **Si faux positif** : rare à ce niveau (c'est un simple indicateur, pas une alerte critique).

## 100101 -- Brute force (niveau 10)

- **Lire** : `data.source_ip`, nombre d'échecs dans la fenêtre, `data.login_identifier` ciblé.
- **Confirmer** : vrai positif si la source et le compte correspondent à un scénario de test connu (RB-01) ou à une IP inattendue en dehors des tests.
- **Agir** : dans un contexte réel, bloquer la source ou verrouiller le compte ciblé. Dans ce projet (labo local) : consigner dans le rapport de qualification, vérifier si 100103 suit (compte compromis).
- **Si faux positif** : vérifier si le trafic de référence a produit involontairement des échecs (erreur de configuration du script).

## 100102 -- Password spraying (niveau 10)

- **Lire** : `data.source_ip`, liste des `data.login_identifier` distincts touchés.
- **Confirmer** : vrai positif si plusieurs comptes réels sont ciblés depuis une même source avec peu d'essais chacun.
- **Agir** : équivalent à 100101, avec un périmètre de comptes plus large à surveiller.
- **Si faux positif** : vérifier que le script de trafic ne simule pas plusieurs connexions ratées par erreur de configuration (mauvais mot de passe dans le script).

## 100103 -- Connexion réussie après brute force (niveau 12, critique)

- **Lire** : `data.source_ip`, `data.user`, horodatage par rapport à l'alerte 100101/100102 précédente.
- **Confirmer** : quasiment toujours un vrai positif dans ce projet (le seul scénario produisant cette séquence est une attaque délibérée, RB-01 poussé jusqu'au succès).
- **Agir** : priorité maximale. Dans un contexte réel : déconnexion immédiate de la session, réinitialisation du mot de passe du compte concerné.
- **Si faux positif** : vérifier qu'un utilisateur légitime n'a pas simplement mal tapé son mot de passe plusieurs fois avant de réussir (peu probable au-delà du seuil de 5).

## 100200 / 100201 -- Injection SQL (query / body, niveau 10)

- **Lire** : `data.query` ou `data.body`, `data.endpoint`, `data.user`.
- **Confirmer** : relire le motif détecté. Un faux positif plausible est un texte libre légitime contenant par coïncidence une suite de caractères proche d'un motif SQL (très rare avec les motifs serrés retenus, voir `docs/detection.md` section 4.2).
- **Agir** : vérifier dans `app.json` si la requête a provoqué une erreur serveur (100202 associée) ; si oui, l'injection a potentiellement atteint la base.
- **Si faux positif** : documenter l'exemple exact dans `docs/alert-qualification-report.md` et affiner le motif si le cas est susceptible de se reproduire.

## 100202 -- Erreur SQL côté serveur (niveau 10)

- **Lire** : `data.message` (texte de l'erreur SQLite), `data.endpoint`, `data.query`/`data.body` associés.
- **Confirmer** : vrai positif si le message correspond à une erreur de syntaxe SQL provoquée par une entrée malformée.
- **Agir** : corréler avec 100200/100201 sur le même `request_id` si disponible.
- **Si faux positif** : une erreur SQLite peut aussi survenir sur un bug applicatif sans intention malveillante ; vérifier le contexte avant de classer en positif.

## 100210 / 100211 -- Traversée de chemin (niveau 10)

- **Lire** : `data.query` (100210) ou `data.url` (100211), valeur du paramètre `doc`.
- **Confirmer** : vrai positif si la valeur contient `../` ou une forme encodée en dehors de l'usage normal (noms de fichiers de `public/kb/`).
- **Agir** : vérifier si la requête a abouti (code 404 attendu, l'application ne sert que les fichiers de `public/kb/`) ou si un contenu a fuité.
- **Si faux positif** : improbable, un nom de fichier légitime ne contient jamais `../`.

## 100220 -- XSS dans le corps (niveau 8)

- **Lire** : `data.body`, `data.endpoint` (commentaire de ticket ou profil).
- **Confirmer** : vrai positif si une balise `<script>` ou un gestionnaire d'événement est présent dans un champ de texte libre.
- **Agir** : vérifier si le contenu a été enregistré (commentaire stocké) : risque pour les prochains visiteurs de la page.
- **Si faux positif** : un utilisateur qui documente légitimement du code HTML dans un ticket (peu probable dans le trafic de référence, à surveiller si le script en génère).

## 100300 -- User-Agent d'outil de scan (niveau 8)

- **Lire** : `data.user_agent`, `data.source_ip`.
- **Confirmer** : le User-Agent est falsifiable ; ce n'est qu'un indice. Croiser avec 100301 / 100303 (comportement en rafale) pour confirmer. Depuis le 05/11/2026, 100300 ne couvre plus les 404 (classées 100302).
- **Agir** : surveiller la source, pas d'action isolée nécessaire.
- **Si faux positif** : un outil légitime de test interne avec un User-Agent similaire (à exclure explicitement si besoin).

## 100301 -- Énumération de chemins (niveau 10)

- **Lire** : `data.source_ip`, nombre de `not_found` dans la fenêtre, liste des chemins testés.
- **Confirmer** : vrai positif si les chemins testés ne correspondent pas à une navigation humaine plausible (succession rapide de chemins génériques).
- **Agir** : dans un contexte réel, limiter le débit depuis la source. Dans ce projet : consigner, vérifier l'absence de ressource sensible exposée.
- **Si faux positif** : un utilisateur qui navigue rapidement entre plusieurs tickets inexistants (peu probable, le trafic de référence ne doit pas produire de 404).

## 100302 -- 404 provoquée par un outil de scan (niveau 8)

- **Lire** : `data.user_agent`, `data.endpoint`, `data.source_ip`.
- **Confirmer** : un chemin générique (`/.env`, `/admin.php`, `/.git/config`) demandé avec un User-Agent d'outil signe une reconnaissance automatisée. Le User-Agent reste falsifiable : croiser avec 100303.
- **Agir** : surveiller la source ; vérifier qu'aucun des chemins testés n'existe réellement.
- **Si faux positif** : un scan de vulnérabilités interne autorisé (à planifier et à exclure par `source_ip`).

## 100303 -- Énumération par un outil de scan (niveau 10)

- **Lire** : `data.source_ip`, `data.user_agent`, liste des chemins testés dans la fenêtre (filtrer `rule.id: 100302` sur la même source).
- **Confirmer** : vrai positif si au moins 10 chemins distincts en 30 s avec un User-Agent d'outil.
- **Agir** : comme 100301 (limiter le débit depuis la source, vérifier l'absence de ressource sensible exposée).
- **Si faux positif** : scan interne autorisé non déclaré.

## 100310 -- Ressource introuvable isolée (niveau 5)

- **Lire** : `data.endpoint`.
- **Confirmer** : une occurrence isolée est généralement bénigne (lien cassé, faute de frappe dans une URL).
- **Agir** : aucune action immédiate.
- **Si faux positif** : par construction (c'est un indicateur de niveau faible, pas une alerte d'attaque).

## 100400 -- Export d'un ticket d'autrui (IDOR, niveau 7)

- **Lire** : `data.user`, `data.resource_id`, `data.resource_owner`.
- **Confirmer** : vrai positif systématique dans ce projet (la fonctionnalité normale de l'application ne prévoit pas qu'un utilisateur exporte le ticket d'un autre).
- **Agir** : vérifier si d'autres exports suivent (risque de 100403, exfiltration).
- **Si faux positif** : aucun scénario légitime identifié à ce stade du projet.

## 100401 -- SSRF via l'administration (niveau 10)

- **Lire** : `data.body` (URL demandée), `data.user`.
- **Confirmer** : vrai positif si l'URL cible une adresse privée, de boucle locale, le service de métadonnées cloud, ou un schéma `file://`/`gopher://`.
- **Agir** : vérifier le contenu de la réponse renvoyée par l'application (visible dans la page `/admin`) pour évaluer la fuite potentielle.
- **Si faux positif** : un administrateur légitime testant une intégration interne connue (à documenter si ça se reproduit souvent, et éventuellement exclure cette cible précise).

## 100402 -- Rotation d'IP pendant une attaque d'authentification (niveau 10)

- **Lire** : `data.remote_addr`, les différentes `data.source_ip` associées.
- **Confirmer** : vrai positif si le même poste change d'IP annoncée pendant une série d'échecs (signe d'évasion délibérée de 100101/100102). Attention : sous Docker ou derrière un proxy, tous les clients partagent le même `remote_addr` ; vérifier que les `source_ip` visent le même compte ou le même rythme régulier.
- **Agir** : traiter comme 100101/100102 mais avec un niveau de suspicion plus élevé (évasion active).
- **Si faux positif** : un script de test mal configuré qui fait varier `X-Forwarded-For` sans le fixer par utilisateur (vérifier `docs/alert-qualification-report.md` section 3).

## 100403 -- Exports en rafale (exfiltration, niveau 10)

- **Lire** : `data.source_ip`, nombre d'exports dans la fenêtre, liste des `data.resource_id`.
- **Confirmer** : vrai positif quasi systématique (un usage normal n'exporte pas 5 tickets d'autrui en une minute).
- **Agir** : priorité haute, équivalent à une tentative d'exfiltration de données.
- **Si faux positif** : aucun scénario légitime identifié.

## 100404 -- Accès refusé (niveau 5)

- **Lire** : `data.user`, `data.endpoint` (généralement `/admin`).
- **Confirmer** : une occurrence isolée est souvent une simple erreur de navigation.
- **Agir** : surveiller si répété (tentative de contournement de contrôle d'accès).
- **Si faux positif** : par construction (niveau faible, informatif).
