# CONTRACT.md : Contrat technique Sentinel X

| | |
|---|---|
| **Projet** | Sentinel X : Observe. Detect. Defend. |
| **Application cible** | SupportDesk (Node.js 20, Express, SQLite, EJS) |
| **Version du contrat** | 1.0.0 (validée) |
| **Date de rédaction** | 16 octobre 2026 |
| **Statut** | Validé par les deux membres de l'équipe le 05/11/2026 (section 1.2) |
| **Dépôt** | `https://github.com/EpitechBachelorPromo2028/B-SPE-322-NCE-3-1-sentinelx-3` |

Ce document est le premier livrable du projet. Il fixe les décisions partagées entre l'axe Instrumentation et l'axe Détection : schéma des logs, ports et réseaux, variables d'environnement, acheminement des logs vers Wazuh, métriques, conventions de détection, d'attaque et de test. Toute modification de ce contrat suit la procédure de la section 17.

Convention de lecture : les éléments marqués **[Décision D-xx]** ont été tranchés lors de la validation (voir section 18) et sont contractuels depuis la version 1.0.0.

---

## Table des matières

1. Équipe, rôles et validation
2. Objet et périmètre
3. Architecture et composants
4. Réseaux et ports
5. Variables d'environnement et secrets
6. Volumes, chemins et fuseau horaire
7. Journalisation applicative (logs JSON)
8. Acheminement des logs vers Wazuh
9. Métriques applicatives (Prometheus)
10. Supervision : Prometheus et Grafana
11. Détection : conventions Wazuh
12. Attaques : Attack Plans, runbooks et règles d'engagement
13. Trafic de référence et mesure des faux positifs
14. Stratégie de tests
15. Organisation du dépôt et collaboration
16. Livrables par étape
17. Gestion des modifications du contrat
18. Décisions ouvertes
19. Annexes

---

## 1. Équipe, rôles et validation

### 1.1 Rôles

| Membre | Rôle principal | Responsabilités |
|---|---|---|
| Faël | Développement / web (Dev) | Application instrumentée (logs, métriques), tests fonctionnels et non fonctionnels (performance, disponibilité), Prometheus et Grafana, script de trafic, docker-compose final, documentation applicative |
| Rayane | Cybersécurité (Cyber) | Déploiement Wazuh, décodeur et règles XML, Attack Plans, runbooks, attaques, qualification des alertes, dashboard Wazuh, tests de sécurité, documentation de la détection |

Les deux membres interviennent conjointement sur : le présent contrat, le dry-run de la chaîne de détection, la validation des Attack Plans, la mesure des faux positifs et la préparation de la démonstration.

### 1.2 Validation

| Membre | Rôle | Date de validation | Approbation |
|---|---|---|---|
| Faël | Dev | 05/11/2026 | Oui |
| Rayane | Cyber | 05/11/2026 | Oui |

Le contrat est considéré comme validé lorsque les deux approbations sont renseignées et que la version est passée à 1.0.0.

---

## 2. Objet et périmètre

### 2.1 Objectif

Une PME exploitant une application web métier subit une activité suspecte (tentatives de connexion répétées, requêtes anormales, navigation erratique sur des endpoints sensibles). Le problème est l'absence de visibilité. Le projet a une double mission :

1. Rendre l'application observable afin de détecter et qualifier tout comportement anormal, via Prometheus et Grafana.
2. Mettre en place une capacité de détection active identifiant en temps réel des schémas d'attaque connus, via Wazuh.

### 2.2 Périmètre

| Inclus | Exclus |
|---|---|
| Instrumentation de SupportDesk (logs JSON, endpoint `/metrics`) | Correction des vulnérabilités de l'application (hors besoin d'instrumentation) |
| Déploiement de Prometheus, Grafana et Wazuh | Toute cible tierce ou réseau extérieur à l'instance Docker locale |
| Règles de détection Wazuh en XML | Mise en production |
| Attaques documentées sur l'instance locale | |
| Tests fonctionnels et non fonctionnels | |
| Mesure du taux de faux positifs | |

### 2.3 Documents de référence

- Sujet officiel Sentinel X (v0.2.2) : référence pour les livrables et l'évaluation.
- Guide de démarrage Sentinel X (octobre 2026) : aide au démarrage, ne remplace pas le sujet.

---

## 3. Architecture et composants

### 3.1 Services

| Service (nom Docker Compose) | Rôle | Image / source | Responsable |
|---|---|---|---|
| `supportdesk` | Application cible instrumentée | Build local depuis `app/` (base `node:20-alpine`) | Dev |
| `prometheus` | Collecte et stockage des métriques | `prom/prometheus` (version épinglée) | Dev |
| `grafana` | Tableaux de bord des métriques | `grafana/grafana` (version épinglée) | Dev |
| `wazuh.certs` | Génération unique des certificats TLS de Wazuh (service ponctuel) | `wazuh/wazuh-certs-generator:0.0.4` | Dev (intégration) |
| `wazuh.manager` | Réception des logs, décodage, règles, alertes | Image Wazuh (version épinglée) | Cyber |
| `wazuh.indexer` | Indexation des alertes | Image Wazuh (version épinglée) | Cyber |
| `wazuh.dashboard` | Interface de consultation des alertes | Image Wazuh (version épinglée) | Cyber |

Règle : toutes les images sont épinglées à un tag explicite. Le tag `latest` est interdit dans la version livrée.

### 3.2 Flux de données

```
Client / script de trafic / attaques
              |
              v
       supportdesk:3000 ---- GET /metrics ----> prometheus:9090 ----> grafana:3000 (publié 3001)
              |
              | logs JSON (une ligne par événement)
              v
   volume partagé (app.json)
              |
              v
       wazuh.manager ----> wazuh.indexer ----> wazuh.dashboard (HTTPS 443)
```

### 3.3 Contraintes de ressources

La pile complète (application, Wazuh, Prometheus, Grafana) demande 8 à 12 Go de RAM. Wazuh seul requiert environ 4 Go. Wazuh peut mettre 5 à 15 minutes à devenir opérationnel au premier démarrage.

Règle d'équipe : Wazuh ne tourne que sur une seule machine à la fois. Si les composants sont répartis sur deux machines, la section 8.3 s'applique.

---

## 4. Réseaux et ports

### 4.1 Ports publiés sur l'hôte

| Service | Port hôte | Port conteneur | Protocole | Usage |
|---|---|---|---|---|
| `supportdesk` | 3000 | 3000 | HTTP | Application et `/metrics` |
| `prometheus` | 9090 | 9090 | HTTP | Interface Prometheus |
| `grafana` | 3001 | 3000 | HTTP | Interface Grafana (3000 est déjà pris par l'application) |
| `wazuh.dashboard` | 443 | 5601 | HTTPS (certificat auto-signé) | Interface Wazuh |
| `wazuh.manager` | 1514, 1515, 55000 | idem | TCP | Agents, enrôlement, API (si utilisés) |
| `wazuh.indexer` | 9200 | 9200 | HTTPS | API indexer (usage interne recommandé) |

Les ports Wazuh correspondent à la configuration Docker mono-nœud standard. Ils sont à vérifier lors du déploiement selon la version retenue, et ce tableau est mis à jour en conséquence.

Règle : aucun conflit de port n'est toléré dans le compose final. Tout nouveau port est ajouté à ce tableau avant d'être utilisé.

### 4.2 Réseaux Docker

| Réseau | Type | Services rattachés | Usage |
|---|---|---|---|
| `sentinelx-net` | bridge | `supportdesk`, `prometheus`, `grafana` | Scraping des métriques, accès Grafana vers Prometheus |
| `wazuh-net` | bridge | `wazuh.manager`, `wazuh.indexer`, `wazuh.dashboard` | Communication interne Wazuh |

Les logs applicatifs ne transitent pas par le réseau : ils passent par un volume partagé (section 8). Si le choix D-01 est modifié (agent Wazuh), `wazuh.manager` et `supportdesk` sont rattachés à un réseau commun.

### 4.3 Adressage interne

Les services se joignent par leur nom Docker Compose (par exemple `http://supportdesk:3000/metrics`, `http://prometheus:9090`). Aucune adresse IP de conteneur n'est codée en dur.

---

## 5. Variables d'environnement et secrets

### 5.1 Application (`supportdesk`)

| Variable | Valeur par défaut | Description |
|---|---|---|
| `PORT` | `3000` | Port d'écoute de l'application |
| `SESSION_SECRET` | `dev-secret-change-in-prod` (existant) | Secret de signature des sessions. À surcharger dans `.env` |
| `LOG_FILE` | `/var/log/app/app.json` | Chemin du fichier de logs JSON |
| `LOG_MAX_FIELD_LENGTH` | `2048` | Longueur maximale (caractères) des champs `query`, `body`, `url`, `message` avant troncature |
| `TZ` | `UTC` | Fuseau horaire du conteneur |
| `DB_PATH` | `app/supportdesk.db` (dans l'image) | Chemin de la base SQLite. Les tests utilisent `:memory:` pour repartir du seed à chaque fichier |

### 5.2 Supervision

| Variable | Service | Description |
|---|---|---|
| `GF_SECURITY_ADMIN_USER` | `grafana` | Identifiant administrateur Grafana |
| `GF_SECURITY_ADMIN_PASSWORD` | `grafana` | Mot de passe administrateur Grafana |

### 5.3 Wazuh

Les variables suivantes sont celles de la configuration Docker mono-nœud Wazuh. Leurs noms exacts sont à confirmer selon la version retenue.

| Variable | Description |
|---|---|
| `INDEXER_USERNAME`, `INDEXER_PASSWORD` | Compte de l'indexer |
| `API_USERNAME`, `API_PASSWORD` | Compte de l'API du manager |
| `DASHBOARD_USERNAME`, `DASHBOARD_PASSWORD` | Compte du dashboard |

### 5.4 Règles de gestion des secrets

- Les valeurs réelles sont stockées dans un fichier `.env` non versionné (présent dans `.gitignore`).
- Un fichier `.env.example` est versionné et documente chaque variable avec une valeur factice.
- Aucun secret réel n'est écrit dans le code, le compose, les logs ou la documentation.
- Les mots de passe par défaut des composants sont remplacés avant la démonstration.

---

## 6. Volumes, chemins et fuseau horaire

| Volume / chemin | Conteneur | Mode | Contenu |
|---|---|---|---|
| Volume nommé `sentinelx-app-logs` | `supportdesk` : `/var/log/app/` | lecture/écriture | Fichier `app.json` |
| Volume nommé `sentinelx-app-logs` | `wazuh.manager` : `/var/log/sentinelx/` | lecture seule | Même fichier vu par Wazuh |
| `monitoring/prometheus/prometheus.yml` | `prometheus` : `/etc/prometheus/prometheus.yml` | lecture seule | Configuration de scraping |
| `monitoring/grafana/provisioning/` | `grafana` : `/etc/grafana/provisioning/` | lecture seule | Sources de données et dashboards provisionnés |
| `monitoring/grafana/dashboards/` | `grafana` : chemin défini dans le provisioning | lecture seule | Dashboards JSON versionnés |
| `wazuh/` (règles, décodeurs, configuration) | `wazuh.manager` | lecture seule | Fichiers de détection versionnés : `wazuh/config/wazuh_manager.conf` monté comme `ossec.conf`, `wazuh/rules/sentinelx_rules.xml` monté dans `/var/ossec/etc/rules/` |
| Volume nommé `wazuh-certs` | `wazuh.indexer`, `wazuh.manager`, `wazuh.dashboard` | lecture seule, fichier par fichier (`volume.subpath`) | Certificats TLS générés par `wazuh.certs` (droits `0400`, uid 1000 / 999), jamais versionnés |

Fuseau horaire : tous les horodatages sont en UTC (ISO 8601). Les conteneurs applicatifs définissent `TZ=UTC`.

Persistance : la base SQLite de SupportDesk est réinitialisée à chaque redémarrage du conteneur et les sessions sont en mémoire. Tout script de test ou de trafic gère donc la reconnexion.

---

## 7. Journalisation applicative (logs JSON)

### 7.1 Principes

1. L'application émet **un événement JSON par ligne** (format JSON Lines), dans le fichier défini par `LOG_FILE`.
2. **Un seul événement est émis par requête HTTP**, avec l'`event_type` le plus spécifique applicable (voir 7.4).
3. Le schéma est **plat** (aucun objet imbriqué) afin d'être compatible avec le décodeur JSON natif de Wazuh et d'éviter les conflits de mapping à l'indexation.
4. Le **type de chaque champ est stable** : un champ ne change jamais de type d'un événement à l'autre.
5. Un champ obligatoire est toujours présent. Un champ optionnel est omis lorsqu'il n'a pas de valeur (aucune valeur `null`).
6. Toute entrée utilisateur est journalisée : paramètres d'URL, corps de requête, chemin brut. Une attaque non journalisée est une attaque non détectable.
7. Les secrets ne sont jamais journalisés (voir 7.7).
8. Un format de log non conforme au présent contrat empêche les règles de se déclencher, sans aucun message d'erreur : la conformité est vérifiée par test (section 14).

### 7.2 Format d'une ligne

- Encodage UTF-8, une ligne terminée par `\n`, un objet JSON valide par ligne.
- Horodatage : ISO 8601 en UTC avec millisecondes et suffixe `Z` (exemple : `2026-10-16T14:32:11.423Z`).
- Écriture non bloquante recommandée (flux ou `appendFile` asynchrone) afin de ne pas dégrader les performances sous charge.

### 7.3 Schéma des champs

| Champ | Type | Obligatoire | Description | Exemple |
|---|---|---|---|---|
| `timestamp` | string (ISO 8601 UTC) | Oui | Horodatage de la fin de traitement de la requête | `2026-10-16T14:32:11.423Z` |
| `level` | string | Oui | Niveau : `INFO`, `WARN` ou `ERROR` (voir 7.5) | `WARN` |
| `event_type` | string | Oui | Type d'événement, valeur du catalogue 7.4 | `auth_failure` |
| `service` | string | Oui | Nom du service émetteur, constante | `supportdesk` |
| `request_id` | string (UUID v4) | Oui | Identifiant unique de la requête. Renvoyé aussi dans l'en-tête de réponse `X-Request-Id` | `3f6c2a9e-...` |
| `source_ip` | string | Oui | Adresse IP du client selon la politique 7.6 | `203.0.113.42` |
| `user` | string | Oui | Nom d'utilisateur de la session, ou `anonymous` si non authentifié | `jdupont` |
| `role` | string | Oui | Rôle de la session : `admin`, `user` ou `anonymous` | `user` |
| `method` | string | Oui | Méthode HTTP | `POST` |
| `endpoint` | string | Oui | Chemin de la requête, sans la chaîne de requête | `/login` |
| `route` | string | Oui | Motif de la route Express correspondante, ou `unmatched` | `/tickets/:id/export` |
| `url` | string | Oui | URL brute de la requête (`originalUrl`), tronquée à `LOG_MAX_FIELD_LENGTH` | `/kb/view?doc=vpn-guide.html` |
| `status_code` | integer | Oui | Code de statut HTTP de la réponse | `302` |
| `duration_ms` | integer | Oui | Durée de traitement en millisecondes | `12` |
| `message` | string | Oui | Description courte et lisible de l'événement | `Login failed: invalid_password` |
| `query` | string | Oui | Paramètres d'URL sérialisés en JSON, masqués si nécessaire. `{}` si vide | `{"doc":"vpn-guide.html"}` |
| `body` | string | Oui | Corps de requête sérialisé en JSON, masqué (7.7). `{}` si vide | `{"email":"admin@supportdesk.local","password":"[REDACTED]"}` |
| `user_agent` | string | Oui | En-tête `User-Agent` (chaîne vide si absent) | `curl/8.5.0` |
| `login_identifier` | string | Non | Identifiant saisi (champ `email`). Présent sur `auth_success` et `auth_failure` | `admin@supportdesk.local` |
| `resource_id` | string | Non | Identifiant de la ressource ciblée (ticket) | `12` |
| `resource_owner` | string | Non | Nom d'utilisateur du propriétaire de la ressource (créateur du ticket). Présent sur `ticket_export` et `ticket_view` lorsque le ticket existe | `mmartin` |
| `is_owner` | boolean | Non | `true` si l'utilisateur de la session est le propriétaire de la ressource. Présent avec `resource_owner` | `false` |
| `remote_addr` | string | Oui | Adresse IP de la socket TCP, jamais influencée par un en-tête (bridge Docker en local) | `172.18.0.1` |
| `x_forwarded_for` | string | Oui | En-tête `X-Forwarded-For` brut (chaîne vide si absent) | `203.0.113.42` |

Règles complémentaires :

- Les champs `query`, `body`, `url` et `message` sont tronqués à `LOG_MAX_FIELD_LENGTH` caractères (par défaut 2048). La taille totale d'un événement reste très inférieure à la limite d'un événement Wazuh.
- Pour `server_error`, le champ `message` contient le message de l'erreur (sans la pile d'appels).
- `query` est l'objet `req.query` d'Express sérialisé en JSON : les valeurs y sont donc **déjà URL-décodées** (`%2F` → `/`). `url` conserve la forme brute, ce qui permet aussi de repérer un encodage d'évasion.
- Une valeur tronquée de `query` ou `body` n'est plus un JSON valide : les règles s'appuient sur des expressions régulières, pas sur un re-parsing.
- `is_owner` (0.2.0) : Wazuh ne sait pas comparer deux champs d'un même événement (`user` et `resource_owner`) dans une règle. L'application calcule donc la comparaison et la règle IDOR filtre simplement sur `is_owner` = `false`.
- `remote_addr` et `x_forwarded_for` (0.2.0) : complètent la politique 7.6. Une valeur non vide de `x_forwarded_for` alors qu'aucun proxy n'est déployé signale une usurpation d'IP.
- Le fichier `docs/log-schema.md` (optionnel) peut dupliquer ce tableau, mais le présent contrat reste la source de vérité.

### 7.4 Catalogue des `event_type`

La liste est fermée : toute nouvelle valeur passe par la procédure de la section 17.

**Règle de priorité** : les types liés au résultat de la requête (`auth_success`, `auth_failure`, `unauthenticated_access`, `access_denied`, `not_found`, `server_error`) l'emportent sur les types liés à la route.

| `event_type` | Déclencheur | Niveau | Champs spécifiques |
|---|---|---|---|
| `auth_success` | `POST /login` avec identifiants valides (302 vers `/dashboard`) | INFO | `login_identifier` |
| `auth_failure` | `POST /login` avec utilisateur inconnu ou mot de passe invalide (302 vers `/login?error=1`). `message` distingue `unknown_user` et `invalid_password` | WARN | `login_identifier` |
| `logout` | `GET /logout` | INFO | |
| `unauthenticated_access` | Accès à une route protégée sans session (redirection vers `/login`) | WARN | |
| `access_denied` | Réponse 403 (accès à une route administrateur par un non-administrateur) | WARN | |
| `not_found` | Réponse 404 (y compris fichiers statiques inexistants) | WARN | |
| `server_error` | Réponse 5xx via le gestionnaire d'erreurs global | ERROR | `message` = erreur |
| `dashboard_view` | `GET /dashboard` | INFO | |
| `ticket_list` | `GET /tickets` | INFO | `query` (filtres, tri) |
| `ticket_search` | `POST /tickets/search` | INFO | `body` (terme recherché) |
| `ticket_view` | `GET /tickets/:id` | INFO | `resource_id`, `resource_owner` |
| `ticket_export` | `GET /tickets/:id/export` | INFO | `resource_id`, `resource_owner` |
| `ticket_comment` | `POST /tickets/:id/comment` | INFO | `resource_id`, `body` |
| `profile_view` | `GET /profile` | INFO | |
| `profile_update` | `POST /profile` | INFO | `body` |
| `kb_list` | `GET /kb` | INFO | |
| `kb_view` | `GET /kb/view` | INFO | `query` (paramètre `doc`) |
| `admin_view` | `GET /admin` | INFO | |
| `admin_fetch` | `POST /admin/fetch` | INFO | `body` (paramètre `url`) |
| `http_request` | Toute autre requête non classée ci-dessus | INFO | |

Contrôle d'accès aux ressources : pour `ticket_export` et `ticket_view`, l'application renseigne `user` (demandeur) et `resource_owner` (propriétaire) dans le même événement. Cette information est indispensable pour détecter un accès à une ressource d'autrui (le statut HTTP est 200 dans les deux cas).

### 7.5 Niveaux (`level`)

| Niveau | Usage |
|---|---|
| `INFO` | Fonctionnement normal (statuts 2xx et 3xx hors cas listés en WARN) |
| `WARN` | Comportement anormal ou refusé : `auth_failure`, `unauthenticated_access`, `access_denied`, `not_found`, toute réponse 4xx |
| `ERROR` | Erreur serveur (5xx), `server_error` |

### 7.6 Politique `source_ip`

- L'application a `trust proxy` activé : `req.ip` reflète la première valeur de l'en-tête `X-Forwarded-For` lorsqu'il est présent.
- Sans cet en-tête, dans un contexte Docker, l'adresse observée est celle du bridge Docker (même source apparente pour tous les clients).
- Conséquence : le champ `source_ip` est **falsifiable par le client**. Cette limite est assumée pour le projet et mentionnée dans le rapport de qualification.
- Tous les scripts de test et de trafic utilisent `X-Forwarded-For` pour simuler des sources distinctes.
- Les règles de détection basées sur l'IP raisonnent donc sur la valeur de `source_ip` journalisée.

### 7.7 Données sensibles et masquage

- Le champ `password` du corps de requête est systématiquement remplacé par `[REDACTED]`.
- Plus généralement, toute clé dont le nom contient `pass`, `pwd`, `secret` ou `token` (insensible à la casse) est masquée.
- Les cookies, l'identifiant de session et les en-têtes d'autorisation ne sont jamais journalisés.
- Le masquage est appliqué avant sérialisation de `body` et `query`.
- La conformité est vérifiée par un test automatisé (section 14).

### 7.8 Exclusions

| Requête | Traitement |
|---|---|
| `GET /metrics` | Ni journalisée ni comptée dans les métriques HTTP (évite le bruit généré par le scraping toutes les 15 secondes) |
| `GET /health` | Ni journalisée ni comptée. Renvoie `{"status":"ok"}` après une requête SQLite ; utilisée par le `HEALTHCHECK` Docker et `depends_on: condition: service_healthy` |
| Fichiers statiques existants (`/bootstrap/*`, `/kb/*.html`) | Servis avant la session et avant le middleware de journalisation : non journalisés. Les statiques inexistants retombent dans le routeur et produisent un `not_found` |

Point d'attention à vérifier : les fichiers de `public/kb/` étant servis par le middleware statique, ils sont accessibles sans authentification et sans trace dans les logs. Ce constat est consigné et pourra être exploité dans un scénario d'attaque.

### 7.9 Exemples

Échec d'authentification :

```json
{"timestamp":"2026-10-16T14:32:11.423Z","level":"WARN","event_type":"auth_failure","service":"supportdesk","request_id":"3f6c2a9e-8d2b-4c1a-9a55-6d1c0f3b2e11","source_ip":"203.0.113.42","user":"anonymous","role":"anonymous","method":"POST","endpoint":"/login","route":"/login","url":"/login","status_code":302,"duration_ms":4,"message":"Login failed: invalid_password","query":"{}","body":"{\"email\":\"admin@supportdesk.local\",\"password\":\"[REDACTED]\"}","user_agent":"curl/8.5.0","login_identifier":"admin@supportdesk.local"}
```

Export d'un ticket appartenant à un autre utilisateur :

```json
{"timestamp":"2026-10-16T14:35:02.101Z","level":"INFO","event_type":"ticket_export","service":"supportdesk","request_id":"b21d7c64-2f0e-45a8-bd13-0c9e44a1f7aa","source_ip":"198.51.100.7","user":"jdupont","role":"user","method":"GET","endpoint":"/tickets/3/export","route":"/tickets/:id/export","url":"/tickets/3/export","status_code":200,"duration_ms":6,"message":"Ticket exported","query":"{}","body":"{}","user_agent":"curl/8.5.0","resource_id":"3","resource_owner":"mmartin"}
```

### 7.10 Compatibilité avec le décodeur JSON natif de Wazuh

- Chaque ligne est un objet JSON autonome et valide.
- Les champs sont plats, de types stables, sans valeur `null`.
- Les règles Wazuh s'appuient sur `<decoded_as>json</decoded_as>` et sur les champs `event_type`, `source_ip`, `user`, `status_code`, `query`, `body`, etc.
- Un décodeur personnalisé n'est créé que si un besoin précis n'est pas couvert par le décodeur natif. Il est alors versionné dans `wazuh/decoders/` et documenté.
- Dans le dashboard Wazuh, les champs apparaissent sous le préfixe `data.` (par exemple `data.event_type`). Confirmé lors du dry-run du 30/10/2026.
- Comportements constatés avec Wazuh 4.14.8 (`wazuh-logtest`, 30/10/2026) :
  - la règle native 86600 (« Suricata messages ») capte tout JSON possédant `timestamp` et `event_type`, donc tous nos logs. Les règles SentinelX sont déclarées filles de 86600 (`<if_sid>86600</if_sid>`) ; une règle racine sur `decoded_as json` ne serait jamais évaluée ;
  - la clé `user` est rangée dans le champ statique `dstuser` (`$(dstuser)` dans les descriptions, `data.dstuser` dans le dashboard) ;
  - la clé `url` est rangée dans le champ statique `url` : s'utilise avec `<url>`, pas avec `<field name="url">` (qui fait rejeter tout le fichier de règles) ;
  - Wazuh n'émet qu'une alerte par événement : la première règle fille qui correspond dans l'ordre du fichier.

---

## 8. Acheminement des logs vers Wazuh

### 8.1 Méthode retenue **[Décision D-01]**

Volume Docker partagé entre `supportdesk` (écriture) et `wazuh.manager` (lecture seule), et lecture du fichier par le journalisateur du manager (`localfile`, format JSON).

Extrait de configuration du manager (`wazuh/config/ossec-localfile.xml`, à intégrer à `ossec.conf`) :

```xml
<localfile>
  <log_format>json</log_format>
  <location>/var/log/sentinelx/app.json</location>
</localfile>
```

Implémenté dans le `docker-compose.yml` final : le volume `sentinelx-app-logs` est monté en lecture seule sur `/var/log/sentinelx` dans `wazuh.manager`, et ce `localfile` fait partie de `wazuh/config/wazuh_manager.conf`. Vérifié de bout en bout par `scripts/dry-run.sh` le 30/10/2026 (alerte 100100, niveau 7, bonne source).

### 8.2 Données d'entraînement

Les jeux de logs d'entraînement fournis avec le sujet (authentification, attaques web, scans) sont stockés dans `wazuh/samples/` et utilisés avec `wazuh-logtest` avant le passage aux logs réels de l'application.

### 8.3 Variante en cas de répartition sur deux machines

Si l'application et Wazuh tournent sur deux machines distinctes, le volume partagé n'est pas utilisable. La variante est un agent Wazuh installé à côté de l'application, lisant le fichier et le transmettant au manager (ports 1514 et 1515). Cette variante est documentée dans `docs/wazuh-setup.md` si elle est retenue. Le compose final reste unique et utilise la méthode D-01.

### 8.4 Procédure de vérification (dry-run)

1. Générer une requête qui produit un `auth_failure`.
2. Vérifier la présence de la ligne dans `app.json`.
3. Vérifier la réception dans Wazuh (outil `wazuh-logtest` puis dashboard).
4. Vérifier que `event_type` est visible dans les champs.
5. Vérifier le déclenchement d'au moins une règle personnalisée, la sévérité et la source.
6. Faire reproduire la procédure par l'autre membre.

---

## 9. Métriques applicatives (Prometheus)

### 9.1 Endpoint

| Propriété | Valeur |
|---|---|
| Chemin | `GET /metrics` |
| Authentification | Aucune |
| Format | Texte Prometheus (exposition format), en-tête `Content-Type` fourni par `prom-client` (`register.contentType`) |
| Bibliothèque | `prom-client` |
| Registre | **Unique**, instancié dans un seul module (`metrics.js`) et exporté partout |

Un format non conforme est rejeté silencieusement par Prometheus : la sortie de `/metrics` est vérifiée (`curl http://localhost:3000/metrics`) et testée (section 14).

### 9.2 Métriques définies

Préfixe commun : `supportdesk_`.

| Nom | Type | Labels | Description |
|---|---|---|---|
| `supportdesk_http_requests_total` | Counter | `method`, `route`, `status_code` | Nombre de requêtes HTTP traitées |
| `supportdesk_http_request_duration_seconds` | Histogram | `method`, `route` | Durée de traitement des requêtes |
| `supportdesk_auth_attempts_total` | Counter | `result` (`success`, `failure`) | Tentatives d'authentification |
| `supportdesk_log_events_total` | Counter | `event_type`, `level` | Événements journalisés, par type (lien direct entre logs et métriques) |
| `supportdesk_http_requests_in_flight` | Gauge | Aucun | Requêtes en cours de traitement (saturation, tests de charge) |
| `supportdesk_*` (métriques par défaut) | Gauge / Counter | Aucun | Métriques process et Node.js via `collectDefaultMetrics({ prefix: 'supportdesk_' })` |

Buckets de l'histogramme (secondes) : `0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5`.

### 9.3 Règles de conception

- Le label `route` utilise le **motif de route** (`/tickets/:id`), jamais le chemin brut, pour borner la cardinalité. Les requêtes sans route correspondante utilisent la valeur `unmatched`.
- Aucun label ne contient d'identifiant utilisateur, d'IP, de ticket ou de contenu saisi.
- Les choix de métriques sont justifiés dans `docs/monitoring.md` (exigence du sujet : justifier les choix techniques).
- `GET /metrics` et `GET /health` sont exclus des métriques HTTP (7.8).

---

## 10. Supervision : Prometheus et Grafana

### 10.1 Prometheus

| Paramètre | Valeur |
|---|---|
| Fichier | `monitoring/prometheus/prometheus.yml` |
| `scrape_interval` | `15s` |
| Job | `supportdesk` |
| Cible | `supportdesk:3000` (nom du service dans le compose) |
| Chemin de scraping | `/metrics` |

### 10.2 Grafana

| Paramètre | Valeur |
|---|---|
| Accès | `http://localhost:3001` |
| Source de données | Prometheus, `http://prometheus:9090` (provisionnée) |
| Dashboards | Versionnés en JSON dans `monitoring/grafana/dashboards/`, chargés par provisioning |

Contenu minimal du dashboard : taux de requêtes par route et par statut, latence (p50, p95), tentatives d'authentification par résultat, événements par `event_type`, taux d'erreurs 4xx et 5xx.

SLO (bonus) : disponibilité 99,5 % (requêtes sans 5xx) et latence 95 % des requêtes en moins de 250 ms, calculés par les règles d'enregistrement `monitoring/prometheus/rules/slo.yml` et suivis avec leur budget d'erreur dans Grafana (`docs/monitoring.md` §5).

---

## 11. Détection : conventions Wazuh

### 11.1 Fichiers et organisation

| Élément | Emplacement |
|---|---|
| Règles personnalisées | `wazuh/rules/sentinelx_rules.xml` |
| Décodeurs personnalisés (si besoin) | `wazuh/decoders/sentinelx_decoders.xml` |
| Configuration `localfile` | `wazuh/config/` |
| Échantillons de logs de test | `wazuh/samples/` |

### 11.2 Identifiants de règles

Les identifiants personnalisés commencent à 100000. Plages réservées :

| Plage | Famille |
|---|---|
| 100100 à 100199 | Authentification (échecs, brute force) |
| 100200 à 100299 | Attaques web (injection SQL, traversée de chemin) |
| 100300 à 100399 | Reconnaissance et scans (énumération de chemins, 404 répétés) |
| 100400 à 100499 | Contrôle d'accès (accès à la ressource d'autrui, accès administrateur, SSRF) |
| 100900 à 100999 | Règles de test et de dry-run |

Le groupe Wazuh commun est `sentinelx`.

### 11.3 Niveaux de sévérité

| Niveau Wazuh | Signification dans ce projet | Exemple |
|---|---|---|
| 3 | Information | Événement légitime tracé pour contexte |
| 5 | Faible | Événement isolé suspect (une 404) |
| 7 | Moyen | Échec d'authentification unitaire |
| 10 | Élevé | Série d'échecs d'authentification (brute force), motif d'injection détecté |
| 12 | Critique | Corrélation de plusieurs étapes d'attaque |

### 11.4 Exigences par règle

Chaque règle :

- cible un motif d'attaque distinct ;
- porte un identifiant dans la plage de sa famille, une description claire et un niveau cohérent avec 11.3 ;
- utilise des seuils (`frequency` et `timeframe`) lorsqu'il s'agit d'une répétition, avec justification dans la documentation ;
- référence la technique MITRE ATT&CK correspondante (balise `<mitre>`) ;
- est testée avec `wazuh-logtest` sur des échantillons positifs et négatifs ;
- est vérifiée sur le trafic normal pour confirmer l'absence de faux positif ;
- est décrite dans `docs/detection.md` (objectif, logique, seuils, limites connues).

Exemple de départ (règle d'échec d'authentification) :

```xml
<group name="sentinelx,">
  <rule id="100100" level="7">
    <decoded_as>json</decoded_as>
    <field name="event_type">auth_failure</field>
    <description>SentinelX : échec d'authentification</description>
  </rule>
</group>
```

### 11.5 Dashboard Wazuh

Le dashboard configuré comprend des filtres et vues par sévérité, chronologie, type d'événement et source. La configuration est documentée et exportée dans `wazuh/dashboard/` si possible.

---

## 12. Attaques : Attack Plans, runbooks et règles d'engagement

### 12.1 Règles d'engagement

- Les attaques sont **limitées à l'instance Docker locale** de SupportDesk.
- Aucune cible tierce. Aucun scan réseau hors périmètre, ni sur un autre système, ni sur le réseau de l'école.
- Toute contrainte propre à un scénario est consignée dans son Attack Plan.
- Aucune attaque n'est lancée avant validation écrite de son Attack Plan par les deux membres.

### 12.2 Attack Plans

- Au moins **3 Attack Plans complets**, écrits et validés **avant** l'attaque.
- Emplacement : `attacks/attack-plans/AP-<NN>-<nom>.md`.
- Le modèle du sujet est suivi à l'identique (annexe A).
- Les critères de succès précisent : sévérité minimale attendue, identifiant de règle, délai maximal.

### 12.3 Runbooks

- Un runbook reproductible par scénario, dans `attacks/runbooks/RB-<NN>-<nom>.md`.
- Contenu minimal : prérequis, commandes exécutées, observations, alertes obtenues (règle, niveau, capture ou extrait).
- Un autre membre doit pouvoir rejouer le scénario à partir du seul runbook.

### 12.4 Scénarios prévus

| Réf. | Scénario | Endpoint(s) | Technique MITRE ATT&CK (à confirmer) |
|---|---|---|---|
| AP-01 | Force brute sur l'authentification | `POST /login` | T1110 Brute Force |
| AP-02 | Injection SQL | `GET /tickets`, `POST /tickets/search` | T1190 Exploit Public-Facing Application |
| AP-03 | Traversée de chemin et énumération | `GET /kb/view`, énumération de chemins | T1190 / T1595.003 Wordlist Scanning |
| AP-04 (optionnel) | Accès à la ressource d'un autre utilisateur | `GET /tickets/:id/export` | À définir |
| AP-05 (optionnel) | Requête côté serveur forgée | `POST /admin/fetch` | À définir |

### 12.5 Outils autorisés (indicatif)

`curl`, `hydra`, `ffuf`, `gobuster`, `sqlmap` (liste à ajuster dans chaque Attack Plan).

---

## 13. Trafic de référence et mesure des faux positifs

### 13.1 Script de trafic **[Décision D-02]**

Un script de trafic réaliste simule l'usage normal de SupportDesk. Il sert de référence pour mesurer le taux de faux positifs.

| Paramètre | Valeur proposée | Statut |
|---|---|---|
| Outil | Script Node sans dépendance `tests/traffic/traffic.js` (v1.0.0), graine aléatoire fixe (`--seed 42`) | Validé (D-02) |
| Utilisateurs simulés | 10 utilisateurs, les 10 comptes du seed | Validé (D-02) |
| Débit | 5 requêtes par seconde au total (limiteur global) | Validé (D-02) |
| Durée de la mesure | 30 minutes | Validé (D-02) |
| Sources | Une IP fixe par compte via `X-Forwarded-For` : `198.51.100.21` à `198.51.100.30`. User-Agent `SentinelX-Traffic/1.0` | Fixé |
| Parcours | Connexion, dashboard, liste, recherche, consultation, export de ses tickets, commentaire, profil, base de connaissances, administration (admins), déconnexion. Aucun 403, 404, échec de connexion ni saisie contenant un motif d'attaque (détail : `docs/traffic.md`) | Validé (D-02) |
| Reconnexion | Automatique après redémarrage du conteneur | Fixé |

L'outil, le volume et la durée sont définis, figés et partagés avant le début de toute mesure.

### 13.2 Validité de la mesure

La fenêtre de mesure du taux de faux positifs n'est valable que si le script de trafic est stable, finalisé et reproductible. Toute modification du script après le début d'une mesure invalide cette mesure.

### 13.3 Définition des indicateurs

| Indicateur | Définition |
|---|---|
| Taux de faux positifs | Nombre d'alertes classées faux positif divisé par le nombre total d'alertes générées sur la fenêtre de trafic normal |
| Alertes pour 1000 requêtes normales | Nombre d'alertes générées pendant la fenêtre, rapporté à 1000 requêtes normales |
| Objectif | Aucun faux positif sur le trafic normal en fin de projet |

### 13.4 Rapport de qualification des alertes

Fichier `docs/alert-qualification-report.md`, contenant pour chaque alerte : horodatage, identifiant de règle, niveau, source, classification (vrai positif ou faux positif), justification, action (ajustement de seuil, de condition, ou conservation). Le rapport inclut le taux de faux positifs mesuré et la méthodologie de mesure.

---

## 14. Stratégie de tests

### 14.1 Tests fonctionnels

| Élément | Définition |
|---|---|
| Périmètre | Endpoints critiques : `POST /login`, `GET /tickets`, `POST /tickets/search`, `GET /tickets/:id`, `GET /tickets/:id/export`, `POST /tickets/:id/comment`, `GET/POST /profile`, `GET /kb/view`, `GET /admin`, `POST /admin/fetch`, `GET /metrics` |
| Outil | Exécuteur de tests Node.js intégré (`node:test`) et `fetch` **[Décision D-03]** |
| Emplacement | `tests/functional/` |
| Couverture | Taux de couverture des endpoints : nombre d'endpoints testés sur le nombre d'endpoints cartographiés. Documenté dans `docs/test-coverage.md` |
| Cas minimaux | Chemin nominal, accès sans session, accès non-administrateur, entrée invalide, reconnexion après redémarrage |

### 14.2 Tests de conformité de l'instrumentation

| Test | Vérification |
|---|---|
| Validité JSON | Chaque ligne de `app.json` est un JSON valide |
| Schéma | Tous les champs obligatoires présents, types conformes à 7.3 |
| Catalogue | `event_type` appartient au catalogue 7.4 |
| Masquage | Aucun mot de passe en clair dans les logs |
| Unicité | Un seul événement par requête, `request_id` unique |
| `auth_failure` | Un échec de connexion produit bien `auth_failure` (malgré le statut 302) |
| `/metrics` | Sortie conforme au format texte Prometheus et présence des métriques de 9.2 |

### 14.3 Tests non fonctionnels

| Catégorie | Objectif | Responsable | Exemple de critère |
|---|---|---|---|
| Performance | Mesurer l'impact de la journalisation et des métriques sous charge | Dev | Latence p95 documentée avec et sans instrumentation, `/metrics` fonctionnel sous charge |
| Disponibilité | Vérifier la reprise après redémarrage et la stabilité de la pile | Dev | Redémarrage de `supportdesk` sans perte de la chaîne de journalisation, temps de démarrage à froid documenté |
| Sécurité | Vérifier l'absence de fuite de données dans les logs et la tenue des règles d'engagement | Cyber | Aucun secret dans les logs, contrôle d'accès documenté, périmètre d'attaque respecté |

Emplacement : `tests/non-functional/`.

### 14.4 Tests de charge finaux

Réalisés en phase 3 sur la pile complète, avec le script de trafic figé. Ils vérifient que le trafic normal ne génère aucun faux positif et que l'application instrumentée reste stable sous charge.

---

## 15. Organisation du dépôt et collaboration

### 15.1 Arborescence

```
sentinelx/
├── CONTRACT.md
├── README.md
├── docker-compose.yml
├── .env.example
├── .gitignore
├── app/                      # SupportDesk instrumentée
├── monitoring/
│   ├── prometheus/prometheus.yml
│   └── grafana/{provisioning,dashboards}/
├── wazuh/
│   ├── rules/
│   ├── decoders/
│   ├── config/
│   ├── dashboard/
│   └── samples/
├── attacks/
│   ├── attack-plans/
│   └── runbooks/
├── tests/
│   ├── functional/
│   ├── non-functional/
│   └── traffic/
└── docs/
    ├── endpoints.md
    ├── monitoring.md
    ├── detection.md
    ├── wazuh-setup.md
    ├── test-coverage.md
    └── alert-qualification-report.md
```

### 15.2 Méthode de collaboration **[Décision D-04]**

| Sujet | Convention |
|---|---|
| Branches | `main` stable. Une branche par axe : `feat/instrumentation`, `feat/detection`. Branches courtes pour les documents (`docs/...`) |
| Revue | Toute fusion dans `main` passe par une pull request relue par l'autre membre |
| Commits | Messages au format `type: description` (`feat`, `fix`, `docs`, `test`, `chore`) |
| Suivi des tâches | Tableau partagé (issues Git ou board), un responsable par tâche |
| Point d'équipe | Point quotidien de 10 à 15 minutes : réalisé, bloquant, besoin de l'autre axe |
| Canal de communication | `<à préciser>` |
| Secrets | Jamais versionnés (section 5.4) |

### 15.3 Docker Compose

- Pendant le développement, Wazuh peut tourner dans un compose séparé (`wazuh/config/docker-compose.override.yml`). Depuis la version 0.3.0, le `docker-compose.yml` racine intègre les sept services (application, Prometheus, Grafana, génération des certificats, indexer, manager, dashboard) avec healthchecks et `depends_on: condition: service_healthy` ; démarrage à froid complet mesuré à 70 s (`docs/deployment.md`).
- Le livrable final est un **unique `docker-compose.yml`** à la racine, intégrant application, Prometheus, Grafana et Wazuh, démarrable avec une seule commande.
- Les prérequis hôte sont documentés (par exemple `vm.max_map_count=262144` sous Linux).
- Les images sont épinglées (section 3.1).
- Des `healthcheck` explicites et des `depends_on` avec `condition: service_healthy` sont ajoutés lorsque c'est pertinent.

### 15.4 Définition de « terminé »

Une tâche est terminée lorsque : le code ou le document est fusionné via pull request relue, le comportement est vérifié par un test ou une procédure reproductible, la documentation associée est à jour, et ce contrat reste cohérent.

---

## 16. Livrables par étape

### 16.1 Étape 1 : Getting Started

- [ ] Contrat technique `CONTRACT.md` versionné à la racine du dépôt
- [ ] Version instrumentée (V1) de l'application : logs JSON et endpoint `/metrics`
- [ ] Environnement Wazuh déployé et connecté à des logs (d'entraînement ou de l'application)
- [ ] Quelques règles de détection, testées sur des logs
- [ ] Documentation : application, tests, outil de détection
- [ ] Suite de tests fonctionnels couvrant les endpoints critiques, avec taux de couverture documenté
- [ ] Cartographie des endpoints (`docs/endpoints.md`)

### 16.2 Étape 2 : Attaques et détections

- [ ] Dry-run de la chaîne de détection réussi et reproductible
- [ ] Au moins 3 Attack Plans complets, écrits et validés avant attaque
- [ ] Runbooks reproductibles (un par scénario, avec commandes, observations et alertes)
- [ ] Règles Wazuh en XML, chacune ciblant un motif d'attaque distinct
- [ ] Alertes de détection fonctionnelles (seuils pertinents, niveau de sévérité, contexte)
- [ ] Script de trafic réaliste
- [ ] Tests non fonctionnels : performance, sécurité, disponibilité
- [ ] Instrumentation ajustée pour les événements manquants aux règles (contrat mis à jour)

### 16.3 Étape 3 : Finalisation et démonstration

- [ ] Dépôt Git complet : code, configuration, documentation, scripts, runbooks
- [ ] `docker-compose.yml` final intégrant application, Prometheus, Grafana et Wazuh, facilement reproductible
- [ ] Application instrumentée : logs JSON et `/metrics` sous charge
- [ ] Éléments de monitoring versionnés (configuration Prometheus, dashboard Grafana)
- [ ] Éléments de détection versionnés (règles, Attack Plans, runbooks)
- [ ] Tests fonctionnels et non fonctionnels finalisés
- [ ] Documentation d'installation et d'usage (application, monitoring, détection)
- [ ] Dashboard Wazuh configuré (filtres par sévérité, chronologie, type d'événement, source)
- [ ] Mesure du taux de faux positifs sur la durée de trafic convenue, avec script de trafic figé
- [ ] Rapport de qualification des alertes (classification, taux mesuré, justification de chaque faux positif)
- [ ] Présentation avec démonstration en direct, répétée depuis une pile lancée à froid

### 16.4 Bonus (hors périmètre obligatoire)

Reconstitution de la chronologie d'un incident, scénario d'attaque enchaîné, second SIEM comparé, déclenchement automatisé par script CI, contournement et durcissement d'une règle, mesure du temps de détection, healthchecks et temps de démarrage à froid, SLO et error budget, enrichissement GeoIP, playbooks de triage, middleware de corrélation alerte / métrique / log. Les bonus retenus sont ajoutés à ce contrat par la procédure de la section 17.

---

## 17. Gestion des modifications du contrat

1. Tout changement (champ de log, `event_type`, port, variable, métrique, convention) fait l'objet d'une pull request modifiant `CONTRACT.md`.
2. La pull request décrit l'impact sur l'axe Instrumentation et sur l'axe Détection.
3. Elle est approuvée par les **deux** membres avant fusion.
4. La version du contrat suit le principe suivant : version majeure en cas de changement incompatible du schéma de logs ou des noms de métriques, mineure en cas d'ajout compatible, patch pour une correction de forme.
5. Le code et les règles impactés sont mis à jour dans la même pull request ou dans une pull request liée, avant la fusion du changement dans `main`.
6. L'historique ci-dessous est tenu à jour.

### Historique des versions

| Version | Date | Auteur | Modification |
|---|---|---|---|
| 0.1.0 | 16/10/2026 | Rayane | Première version (brouillon) |
| 0.2.0 | 20/10/2026 | Faël | Ajouts compatibles issus de l'implémentation V1 : champs `is_owner`, `remote_addr`, `x_forwarded_for` ; endpoint `/health` ; métrique `supportdesk_http_requests_in_flight` ; variable `DB_PATH` ; précisions sur `query` décodée et la troncature |
| 0.2.1 | 29/10/2026 | Faël | Valeurs de D-02 alignées sur le script de trafic implémenté (`docs/traffic.md`) |
| 0.3.0 | 30/10/2026 | Faël | Compose final avec Wazuh (service `wazuh.certs`, volume `wazuh-certs`), D-01 implémenté et vérifié, comportements Wazuh constatés (règle 86600, champs statiques `dstuser` et `url`), SLO |
| 1.0.0 | 05/11/2026 | Rayane, Faël | Version validée par les deux membres ; décisions D-01 à D-08 tranchées ; règles v3 (nouvelles règles 100302, 100303, 100402 active) dans la plage 100300-100499 existante, sans changement du schéma de logs |

---

## 18. Décisions (tranchées en 1.0.0)

| Réf. | Sujet | Proposition | Statut |
|---|---|---|---|
| D-01 | Acheminement des logs vers Wazuh | Volume partagé et `localfile` JSON ; agent en variante multi-machines | Validé (05/11/2026), vérifié par dry-run |
| D-02 | Script de trafic (outil, volume, durée) | Script Node, 10 utilisateurs, 5 req/s, 30 minutes, une IP par compte | Validé (05/11/2026), tag `traffic-v1.0` |
| D-03 | Outil de tests fonctionnels | `node:test` et `fetch` | Validé (05/11/2026), `tests/functional/` |
| D-04 | Méthode de collaboration | Pull requests croisées, point quotidien, tableau de tâches | Validé (05/11/2026) |
| D-05 | Politique `source_ip` | `X-Forwarded-For` accepté, limite assumée et documentée | Validé (05/11/2026) |
| D-06 | Journalisation des fichiers statiques | Non journalisés ; `not_found` pour les statiques inexistants | Validé (05/11/2026) |
| D-07 | Troncature des champs | 2048 caractères par champ (`LOG_MAX_FIELD_LENGTH`) | Validé (05/11/2026) |
| D-08 | Seuils et niveaux de sévérité | Table 11.3, seuils fixés selon les tests (`docs/detection.md` §4) | Validé (05/11/2026) |

---

## 19. Annexes

### Annexe A : Modèle d'Attack Plan (imposé par le sujet)

```markdown
## Attack Plan -- [Scenario name]

### Rules of engagement

Attacks are limited to the local dockerized instance.
No third-party targets, no network scanning outside scope.
List any additional constraints specific to this scenario here.

### Scope

Endpoints within the attack perimeter.

### Attack vectors

List of attack types (e.g. authentication brute force, SQL injection, path traversal).

### Tools used

List of tools (e.g. curl, hydra, ffuf, sqlmap, gobuster).

### Success criteria

The detection system must generate an alert with severity >= [level] and rule ID [X] within [N]
minutes of launch.

### Stop criteria

Stopping conditions (e.g. alert generated, maximum duration reached, out-of-scope impact
detected).

### MITRE ATT&CK mapping

Targeted technique: [ID] -- [Technique name].
```

### Annexe B : Cartographie des endpoints de SupportDesk

| Méthode | Route | Authentification | Paramètres | `event_type` principal |
|---|---|---|---|---|
| GET | `/` | Non | Aucun | `http_request` |
| GET | `/login` | Non | `error` (query) | `http_request` |
| POST | `/login` | Non | `email`, `password` (corps) | `auth_success` / `auth_failure` |
| GET | `/logout` | Session | Aucun | `logout` |
| GET | `/dashboard` | Session | Aucun | `dashboard_view` |
| GET | `/tickets` | Session | `view`, `status`, `priority`, `sort`, `dir` (query) | `ticket_list` |
| POST | `/tickets/search` | Session | `search` (corps) | `ticket_search` |
| GET | `/tickets/:id` | Session | `id` (chemin) | `ticket_view` |
| GET | `/tickets/:id/export` | Session | `id` (chemin) | `ticket_export` |
| POST | `/tickets/:id/comment` | Session | `id` (chemin), `content` (corps) | `ticket_comment` |
| GET | `/profile` | Session | Aucun | `profile_view` |
| POST | `/profile` | Session | `display_name`, `theme` (corps) | `profile_update` |
| GET | `/kb` | Session | Aucun | `kb_list` |
| GET | `/kb/view` | Session | `doc` (query) | `kb_view` |
| GET | `/admin` | Administrateur | Aucun | `admin_view` |
| POST | `/admin/fetch` | Administrateur | `url` (corps) | `admin_fetch` |
| GET | `/metrics` | Aucune | Aucun | Non journalisé |
| GET | `/bootstrap/*`, `/kb/*.html` | Aucune | Aucun | Non journalisé (statique) |

Notes d'implémentation propres à l'application :

- `POST /login` renvoie un 302 dans les deux cas (succès et échec) : l'`auth_failure` doit être émis explicitement dans le gestionnaire de connexion, ou déduit de l'en-tête `Location` valant `/login?error=1`.
- Le middleware de journalisation est monté après la session et avant les routeurs.
- Le gestionnaire d'erreurs global d'`app.js` émet les `server_error`.

### Annexe C : Traçabilité des exigences du sujet

| Exigence du sujet | Section du contrat |
|---|---|
| Contrat technique définissant schéma de logs, ports et réseaux, variables d'environnement | 4, 5, 6, 7 |
| Tous les champs documentés dans le contrat | 7.3 |
| Un événement JSON par ligne | 7.1, 7.2 |
| Schéma compatible avec le décodeur JSON natif de Wazuh | 7.10 |
| Prise en compte de l'IP du bridge Docker pour `source_ip` | 7.6 |
| Endpoint `/metrics` au format texte Prometheus | 9 |
| Justification des choix techniques de métriques | 9.3 |
| Cartographie des endpoints principaux | Annexe B |
| Logs structurés et métriques conformes au contrat | 7, 9, 14.2 |
| Tests fonctionnels des endpoints critiques, taux de couverture documenté | 14.1 |
| Environnement Wazuh déployé et connecté aux logs | 8 |
| Règles personnalisées testées sur des logs | 11, 14.2 |
| Documentation de l'application, des tests et de l'outil de détection | 15.1, 16.1 |
| Dry-run de la chaîne de détection (cinq questions) | 8.4 |
| Méthode de collaboration convenue avant la phase d'attaque | 15.2 |
| Attack Plans (3 minimum) suivant le modèle, validés avant l'attaque | 12.2, Annexe A |
| Runbooks reproductibles (commandes, observations, alertes) | 12.3 |
| Règles Wazuh XML ciblant chacune un motif distinct | 11.4 |
| Alertes fonctionnelles (seuils, sévérité, contexte) | 11.3, 11.4 |
| Script de trafic réaliste (outil, volume, durée définis et partagés) | 13.1 |
| Tests non fonctionnels : performance, sécurité, disponibilité | 14.3 |
| Règles d'engagement : instance Docker locale uniquement | 12.1 |
| Mapping MITRE ATT&CK | 12.2, 12.4 |
| Tests de charge finaux sans faux positif sur trafic normal | 13, 14.4 |
| Script de trafic stable avant la mesure | 13.2 |
| Mesure du taux de faux positifs sur la durée convenue | 13.1, 13.3 |
| Rapport de qualification des alertes | 13.4 |
| Docker-compose final unique et reproductible | 15.3 |
| Éléments de monitoring versionnés (Prometheus, Grafana) | 10 |
| Éléments de détection versionnés | 11.1, 15.1 |
| Dashboard Wazuh configuré (sévérité, chronologie, type d'événement, source) | 11.5 |
| Documentation d'installation et d'usage | 15.1, 16.3 |
| Présentation avec démonstration en direct | 16.3 |
| Bonus | 16.4 |

### Annexe D : Glossaire

| Terme | Définition |
|---|---|
| Observabilité | Capacité à comprendre l'état interne de l'application à partir de ses logs et métriques |
| SIEM | Système de gestion et de corrélation des événements de sécurité (ici Wazuh) |
| Décodeur | Composant Wazuh qui extrait les champs d'un log |
| Règle | Condition Wazuh qui transforme un événement décodé en alerte |
| Dry-run | Essai à blanc validant la chaîne log, réception, règle, alerte, dashboard |
| Attack Plan | Document décrivant une attaque avant son lancement |
| Runbook | Procédure reproductible d'exécution et d'observation d'un scénario |
| Faux positif | Alerte déclenchée par un comportement légitime |
| IDOR | Accès à la ressource d'un autre utilisateur faute de contrôle de propriété |
| SSRF | Requête sortante forgée par le serveur à la demande d'un client |
| MITRE ATT&CK | Référentiel public des techniques d'attaque |