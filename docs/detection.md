# Détection : règles Wazuh de SentinelX

Documentation du volet détection : objectif, logique et seuils de chaque règle, limites connues et procédure de test. Responsable : Cyber. Références : `CONTRACT.md` (sections 7, 11, 12, 13), `wazuh/rules/sentinelx_rules.xml`, `docs/wazuh-setup.md`. L'ancien `docs/detection-addendum.md` est fusionné ici (sections 4.1, 9 et 10).

---

## 1. Objectif

Détecter en temps réel, à partir des logs JSON de SupportDesk, les comportements correspondant aux scénarios d'attaque du projet (force brute, injection SQL, traversée de chemin, énumération de chemins, accès à la ressource d'autrui, requête serveur forgée, XSS), sans générer d'alerte sur le trafic normal (objectif : zéro faux positif sur le trafic de référence).

## 2. Chaîne de détection

```
SupportDesk -> app.json (volume sentinelx-app-logs)
            -> wazuh.manager (localfile, format json, décodeur JSON natif)
            -> règles sentinelx_rules.xml (groupe sentinelx)
            -> alerte (niveau, MITRE ATT&CK) -> indexer -> dashboard
```

Comportement de Wazuh vérifié dans `wazuh-logtest` (4.14.8, 05/11/2026), qui conditionne l'écriture des règles :

| Constat | Conséquence sur les règles |
|---|---|
| Nos lignes JSON (avec `timestamp` et `event_type`) sont captées par la règle native **86600** « Suricata messages » | Toutes les règles racines SentinelX sont filles de 86600 (`<if_sid>86600</if_sid>`) au lieu de `<decoded_as>json</decoded_as>` |
| Wazuh n'émet **qu'une alerte par événement** : la première règle fille qui correspond | Une requête qui coche plusieurs cases (par exemple injection SQL + User-Agent de scanner) ne produit qu'une alerte |
| Entre règles sœurs, Wazuh teste d'abord les **niveaux les plus élevés**, puis l'ordre du fichier | 100300 (niveau 8) exclut explicitement les `not_found`, sinon elle masquerait 100310 (niveau 5) ; 100102 est placée avant 100101 (même niveau) |
| `if_matched_sid` ne compte que les événements dont l'**alerte finale** est cette règle | Une règle à seuil par famille d'alerte finale : 100301 compte 100310, 100303 compte 100302 |
| `url` et `user` sont des champs statiques | `<url>` au lieu de `<field name="url">` (100211) ; la clé `user` est rangée dans `dstuser` (descriptions en `$(dstuser)`) |
| `<different_field>` compare l'événement courant aux précédents, ce n'est pas un décompte de valeurs distinctes | Seuils de 100102 et 100402 choisis en conséquence |
| Le lecteur XML de Wazuh ne décode pas `&lt;` dans une regex | Chevrons écrits `<` / `>` (PCRE2) dans 100220 |

Les règles s'appuient sur les champs du contrat (section 7.3) : `event_type`, `source_ip`, `login_identifier`, `message`, `query`, `body`, `user_agent`, `is_owner`, `endpoint`, `user`. Un login raté renvoie HTTP 302 comme un succès : la détection d'authentification repose exclusivement sur `event_type`, jamais sur `status_code`.

## 3. Conventions

| Élément | Convention |
|---|---|
| Identifiants | Plages du contrat : 100100-199 authentification, 100200-299 attaques web, 100300-399 reconnaissance, 100400-499 contrôle d'accès, 100900-999 tests |
| Niveaux | 3 information, 5 faible, 7 moyen, 10 élevé, 12 critique |
| Groupes | `sentinelx` (tous), plus des groupes de famille (`web`, `attack`, `sql_injection`, `sentinelx_bruteforce`, etc.) |
| MITRE ATT&CK | Balise `<mitre>` sur chaque règle d'attaque (identifiants à confirmer sur attack.mitre.org) |
| Expressions | `type="pcre2"` pour les motifs complexes, ancres `^...$` pour les valeurs exactes |

## 4. Catalogue des règles

### 4.1 Authentification

| ID | Niveau | Condition | Seuil | MITRE |
|---|---|---|---|---|
| 100100 | 7 | `event_type = auth_failure` | 1 événement | T1110 |
| 100101 | 10 | 100100 répétée, même `source_ip` (brute force) | 5 en 60 s | T1110 |
| 100102 | 10 | 100100 répétée, même `source_ip`, `login_identifier` tous différents (password spraying) | 5 en 120 s | T1110.003 |
| 100110 | 0 | `event_type = auth_success` (base silencieuse, aucune alerte) | n/a | n/a |
| 100402 | 10 | 100100 répétée, même `remote_addr`, la dernière avec une `source_ip` différente (rotation d'IP via `X-Forwarded-For`) | 10 en 60 s | T1110, T1090 |
| 100103 | 12 | 100110 après une alerte du groupe `sentinelx_bruteforce` (100101, 100102 ou 100402), même `source_ip` | 300 s | T1110, T1078 |

Logique : 100101 vise un compte ciblé de façon répétée, 100102 vise plusieurs comptes avec peu d'essais par compte (un seuil par compte ne les voit pas). 100103 est la corrélation de plus haute gravité : un succès après une attaque détectée signale un compte probablement compromis.

Ordre d'évaluation (filles de 100100, même niveau) : 100102, puis 100101, puis 100402. Un brute force classique depuis une IP reste donc classé 100101, un spraying 100102.

100402 (rotation d'IP) : `remote_addr` est l'adresse socket réelle, non falsifiable, alors que `source_ip` vient de `X-Forwarded-For`. Un attaquant qui change d'`X-Forwarded-For` à chaque essai échappe à 100101 et 100102 (groupées par `source_ip`) mais pas à 100402. L'ancienne version (alerte sur la simple présence de `X-Forwarded-For`) a été abandonnée : le script de trafic légitime utilise aussi cet en-tête. Seuil 10 en 60 s et non 3 en 120 s : sous Docker, `remote_addr` vaut la passerelle du bridge pour **tous** les clients, et avec 3 en 120 s une seule IP différente après un brute force déclenchait (constaté dans `wazuh-logtest`).

Limites : derrière Docker ou un proxy, tous les clients partagent le même `remote_addr` ; 100402 peut donc se déclencher si 10 utilisateurs distincts échouent en une minute (improbable pour une PME, aucun cas dans le trafic de référence). Un attaquant lent (moins de 5 essais par minute et par IP) échappe à 100101 : contournement du bonus « fly under the radar », documenté dans `docs/security-tests.md`.

### 4.2 Attaques web

| ID | Niveau | Condition | MITRE |
|---|---|---|---|
| 100200 | 10 | Motif d'injection SQL dans `query` | T1190 |
| 100201 | 10 | Même motif dans `body` | T1190 |
| 100202 | 10 | `event_type = server_error` et `message` contenant une erreur SQL SQLite (`unrecognized token`, `syntax error`, `no such column`, `SQLITE_`...) | T1190 |
| 100210 | 10 | Traversée de chemin dans `query` (`../`, `..\`, `%2e%2e`, `etc/passwd`, `win.ini`...) | T1190 |
| 100211 | 10 | Traversée de chemin dans l'URL brute (formes encodées) | T1190 |
| 100220 | 8 | XSS dans `body` (`<script`, attribut `on...=` sur une balise, `javascript:`) | T1190 |

Motif SQL (100200 et 100201) : `UNION SELECT`, tautologies avec apostrophe (`' OR '1'='1`, `' OR 1=1`), `OR 1=1`, apostrophe suivie d'un marqueur de commentaire, requêtes empilées (`; DROP ...`), `sleep(`, `benchmark(`, `information_schema`, `sqlite_master`, `waitfor delay`.

Choix de conception :
- Les motifs sont volontairement **serrés** : un `select ... from` isolé n'est pas un motif (le texte libre des tickets et des commentaires en contient). Cas de test T07.
- Les champs `query` et `body` étant des chaînes JSON, les motifs évitent de dépendre des guillemets doubles et portent sur l'apostrophe simple, utilisée par les requêtes SQL de l'application.
- 100202 couvre l'injection qui échoue : la requête provoque une erreur 500, journalisée en `server_error` (le type lié au résultat l'emporte sur le type lié à la route), et c'est le message SQL qui la trahit.
- Une même requête ne produit qu'une alerte (comportement de Wazuh) : si `query` et `body` contiennent tous deux un motif, seule la première règle correspondante (100200) est émise.

Limites : un payload fortement obfusqué (commentaires `/**/` internes, encodage en hexadécimal, casse mélangée au-delà de `(?i)`) peut passer ; un texte légitime contenant une apostrophe suivie de `or` et d'une autre apostrophe déclenche un faux positif (très improbable dans le trafic de référence).

### 4.3 Reconnaissance et scans

| ID | Niveau | Condition | Seuil | MITRE |
|---|---|---|---|---|
| 100300 | 8 | `user_agent` d'un outil de scan ou d'attaque (gobuster, nikto, sqlmap, ffuf, wfuzz, nmap, nuclei...), hors `not_found` | 1 événement | T1595 |
| 100310 | 5 | `event_type = not_found` | 1 événement | n/a |
| 100302 | 8 | 100310 et `user_agent` d'un outil de scan (404 provoquée par un scanner) | 1 événement | T1595 |
| 100301 | 10 | 100310 répétée, même `source_ip` (énumération de chemins sans outil identifié) | 10 en 30 s | T1595.003 |
| 100303 | 10 | 100302 répétée, même `source_ip` (énumération par un outil de scan) | 10 en 30 s | T1595.003 |

Limites : le User-Agent est falsifiable (100300 n'est qu'un indice) ; c'est le comportement (rafale de 404) qui constitue la détection robuste. 100310 alerte à chaque 404 (niveau 5, selon le contrat) : un utilisateur qui ouvre un ticket inexistant déclenche donc une alerte de niveau faible. Le script de trafic de référence ne doit pas produire de 404 volontaires, sans quoi elles compteront dans le taux de faux positifs.

### 4.4 Contrôle d'accès

| ID | Niveau | Condition | Seuil | MITRE |
|---|---|---|---|---|
| 100400 | 7 | `event_type = ticket_export` et `is_owner = false` (IDOR) | 1 événement | T1190 |
| 100403 | 10 | 100400 répétée, même `source_ip` (exfiltration) | 5 en 60 s | T1119 |
| 100401 | 10 | `event_type = admin_fetch` et `body` visant une cible interne (loopback, réseaux privés, `169.254.x.x`, noms de services Docker, schémas `file:`, `gopher:`) | 1 événement | T1190 |
| 100404 | 5 | `event_type = access_denied` | 1 événement | n/a |

Choix de conception :
- L'application calcule `is_owner` (comparaison entre le demandeur et le propriétaire du ticket) car Wazuh ne sait pas comparer deux champs d'un même événement.
- La règle IDOR est limitée à l'**export**. La simple consultation d'un ticket d'autrui (`ticket_view`) est probablement un usage normal (la liste de tickets est visible de tous), donc non retenue pour éviter les faux positifs.

### 4.5 Règle désactivée

| ID | Raison |
|---|---|
| 100900 (dry-run) | Alerte sur tout événement SupportDesk. À décommenter temporairement pour valider la chaîne de bout en bout, puis à recommenter. |

## 5. Procédure de test

Prérequis : pile complète démarrée (`docs/deployment.md`). Les règles sont montées dans le manager : après modification, `docker restart wazuh-manager`.

1. Rejouer le jeu de test dans **une seule session** `wazuh-logtest` (les règles à seuil gardent leur état d'un événement à l'autre) :
   ```bash
   python wazuh/scripts/logtest-replay.py
   python wazuh/scripts/logtest-replay.py wazuh/samples/rotation-test-lines.jsonl
   ```
   Le script appelle l'API du manager (`PUT /logtest`, port 55000) ; `--json` produit une sortie exploitable. En interactif : `docker exec -it wazuh-manager /var/ossec/bin/wazuh-logtest`.
2. Comparer au tableau ci-dessous (règle et niveau de l'alerte finale).
3. Rejouer ensuite contre l'application réelle (runbooks `attacks/runbooks/`) et contrôler le dashboard.

Fichiers de test : `wazuh/samples/rules-test-lines.jsonl` (59 lignes : 1 à 28 cas unitaires positifs et négatifs, 29 à 59 lots pour les règles à seuil) et `wazuh/samples/rotation-test-lines.jsonl` (12 échecs, même `remote_addr`, 12 `X-Forwarded-For` différents).

### 5.1 Résultats réels (Wazuh 4.14.8, 05/11/2026) : tous conformes

| Ligne(s) | Cas | Scénario | Alerte obtenue |
|---|---|---|---|
| 1 | T01 | Échec d'authentification (mot de passe invalide) | 100100 (niveau 7) |
| 2 | T02 | Connexion réussie normale (règle de base silencieuse) | 100110 (niveau 0, pas d'alerte) |
| 3 | T03 | Liste de tickets normale | aucune alerte (86600, niveau 0) |
| 4 | T04 | Liste de tickets avec injection SQL (UNION SELECT) et User-Agent sqlmap | 100200 (niveau 10) |
| 5 | T05 | Recherche de tickets normale | aucune alerte (86600, niveau 0) |
| 6 | T06 | Recherche de tickets avec tautologie SQL | 100201 (niveau 10) |
| 7 | T07 | Recherche légitime contenant select / from | aucune alerte (86600, niveau 0) |
| 8 | T08 | Erreur serveur SQLite (injection ratée) | 100202 (niveau 10) |
| 9 | T09 | Erreur serveur sans rapport avec SQL | aucune alerte (86600, niveau 0) |
| 10 | T10 | Lecture normale d'un article de la base de connaissances | aucune alerte (86600, niveau 0) |
| 11 | T11 | Traversée de chemin vers /etc/passwd (404 renvoyé) | 100210 (niveau 10) |
| 12 | T12 | Traversée de chemin encodée (URL brute) | 100210 (niveau 10) |
| 13 | T13 | Commentaire de ticket normal | aucune alerte (86600, niveau 0) |
| 14 | T14 | Commentaire de ticket avec XSS stockée (script) | 100220 (niveau 8) |
| 15 | T15 | Profil avec XSS (attribut onerror) | 100220 (niveau 8) |
| 16 | T16 | Profil normal | aucune alerte (86600, niveau 0) |
| 17 | T17 | Requête 404 isolée (scanner gobuster) | 100302 (niveau 8) |
| 18 | T18 | Requête 404 isolée (utilisateur, curl) | 100310 (niveau 5) |
| 19 | T19 | Export de son propre ticket | aucune alerte (86600, niveau 0) |
| 20 | T20 | Export du ticket d'un autre utilisateur (IDOR) | 100400 (niveau 7) |
| 21 | T21 | Admin : récupération d'une URL externe légitime | aucune alerte (86600, niveau 0) |
| 22 | T22 | Admin : SSRF vers le service de métadonnées cloud | 100401 (niveau 10) |
| 23 | T23 | Admin : SSRF vers un service interne (Prometheus) | 100401 (niveau 10) |
| 24 | T24 | Admin : lecture de fichier local via file:// | 100401 (niveau 10) |
| 25 | T25 | Accès refusé à /admin (non-administrateur) | 100404 (niveau 5) |
| 26 | T26 | Navigation normale : tableau de bord | aucune alerte (86600, niveau 0) |
| 27 | T27 | Requête avec User-Agent d'un outil de fuzzing (ffuf) | 100300 (niveau 8) |
| 28 | T28 | Script de trafic légitime (X-Forwarded-For, UA dédié) | aucune alerte (86600, niveau 0) |
| 29 à 34 | B1 | Brute force : 6 échecs en 12 s, même IP, même compte | 100100 (niveau 7) puis **100101 (niveau 10) à la ligne 32**, 5e échec de l'IP en comptant T01 |
| 35 à 40 | B2 | Password spraying : 6 comptes différents, même IP | 100100 puis **100102 (niveau 10) à la ligne 39**, 5e échec |
| 41 | B3 | Connexion réussie depuis l'IP du brute force B1 | **100103 (niveau 12)** |
| 42 à 53 | B4 | Énumération : 12 not_found en 24 s, User-Agent gobuster | 100302 (niveau 8) puis **100303 (niveau 10) à la ligne 50**, 10e 404 de l'IP en comptant T17 |
| 54 à 59 | B5 | Exports en rafale de tickets d'autrui (exfiltration) | 100400 (niveau 7) puis **100403 (niveau 10) à la ligne 58**, 5e export |
| rotation 1 à 12 | B6 | 12 échecs, même `remote_addr`, `X-Forwarded-For` différent à chaque fois | 100100 puis **100402 (niveau 10) au 10e échec** |

Une seule alerte par événement : T04 (SQL + sqlmap) donne 100200 et non 100300 ; T11 et T12 donnent 100210 (ni 100211, ni 100310). T02 ne produit aucune alerte (100110, niveau 0) mais sert de base à 100103.

### 5.2 Corrections apportées après le passage dans un vrai Wazuh

| Constat (30/10 puis 05/11/2026) | Correction |
|---|---|
| Manager refusant de démarrer : `Field 'url' is static` (100211) | `<url type="pcre2">` (correction Dev, conservée) |
| Aucune règle SentinelX évaluée : tout tombe dans 86600 | Règles racines en `<if_sid>86600</if_sid>` (correction Dev, conservée) |
| `$(user)` vide dans les descriptions | `$(dstuser)` (correction Dev, conservée) |
| Spraying classé 100101 | 100102 placée avant 100101 |
| Énumération par scanner jamais détectée (404 classées 100300) | 100300 exclut `not_found` ; nouvelles règles 100302 et 100303 |
| XSS `<script>` non détectée (T14) | `\x3c` / `\x3e` au lieu de `&lt;` / `&gt;` |
| 100402 (3 en 120 s) déclenchée par une seule IP différente après un brute force | Seuil 10 en 60 s, évaluée après 100102 et 100101 |

## 6. Points vérifiés dans wazuh-logtest

| Point | Résultat |
|---|---|
| Champs `user` et `url` (champs statiques) | `url` accessible uniquement par `<url>` ; `user` rangé dans `dstuser` |
| `is_owner` booléen | Ressort en chaîne `false` : `^false$` fonctionne (T20, B5) |
| `query` et `body` (guillemets échappés) | Valeurs décodées correctement (T04, T06, T15) |
| Sémantique des seuils (`frequency`) | La règle se déclenche au N-ième événement correspondant (N = `frequency`) dans la fenêtre `timeframe` |
| Règle 100103 | Corrélation confirmée : B1 puis B3 dans la même session |
| Règle 100402 | Confirmée sur `rotation-test-lines.jsonl`, `remote_addr` bien extrait |

## 7. Qualification des alertes et faux positifs

Pour chaque règle, le rapport de qualification (`docs/alert-qualification-report.md`) précise : alertes déclenchées pendant le trafic de référence (30 minutes, environ 5 requêtes par seconde, sources variées via `X-Forwarded-For`), classification (vrai positif ou faux positif), justification et ajustement. Objectif : zéro faux positif sur le trafic normal.

Sources de faux positifs identifiées à ce stade :
- 100310 et 100404 (niveau 5) si le script de trafic produit des 404 ou des 403.
- 100200 et 100201 si un texte légitime contient un motif SQL serré (très improbable).
- 100401 si un administrateur récupère légitimement une URL pointant sur un réseau privé.
- 100402 si au moins 10 utilisateurs distincts échouent à se connecter en une minute (tous partagent le `remote_addr` de la passerelle Docker).

## 8. Pistes d'amélioration

- Attaque lente : règle complémentaire à fenêtre longue (par exemple 20 échecs en 30 min par `source_ip`, niveau 7).
- Règle d'énumération d'utilisateurs : `auth_failure` avec `message` `unknown_user` en rafale.
- Corrélation chaînée (authentification, reconnaissance, exfiltration) pour le scénario d'attaque enchaîné.
- Playbook de triage par règle et mesure du temps de détection (bonus).

## 9. Scénarios d'attaque couverts

| Attack Plan | Runbook | Règles ciblées |
|---|---|---|
| AP-01 Force brute | RB-01 | 100100, 100101 |
| AP-02 Injection SQL | RB-02 | 100200, 100201, 100202 |
| AP-03 Traversée de chemin et énumération | RB-03 | 100210, 100211, 100300, 100301, 100302, 100303 |
| AP-04 IDOR sur les exports | RB-04 | 100400, 100403 |
| AP-05 SSRF via l'administration | RB-05 | 100401 |
| AP-06 Attaque enchaînée | RB-06 | 100101, 100103, 100400, 100403 |

## 10. Procédure de calibration des seuils

1. Exécuter chaque runbook une première fois, seuils par défaut (voir `wazuh/rules/sentinelx_rules.xml`).
2. Noter le délai et le nombre d'événements réellement nécessaires au déclenchement (tableaux "Résultat obtenu" de chaque runbook).
3. Si un seuil se révèle trop permissif (une attaque réelle ne le franchit jamais) ou trop sensible (il se déclenche sur un trafic normal plausible), l'ajuster dans `wazuh/rules/sentinelx_rules.xml` et redémarrer le manager (`docker restart wazuh-manager`, règles montées par le compose).
4. Utiliser le générateur de logs du sujet pour affiner plus finement (ratio attaque/normal configurable), en complément des runbooks.
5. Consigner chaque changement de seuil dans l'historique de version de `CONTRACT.md` si le seuil y est documenté, sinon dans le journal de commits de `wazuh/rules/sentinelx_rules.xml`.
