# Cartographie des endpoints — SupportDesk V1

SupportDesk est un gestionnaire de tickets d'assistance interne (Express 4, EJS, SQLite via `better-sqlite3`, sessions `express-session` en mémoire). L'application est **volontairement vulnérable** : les failles listées en section 3 ne sont pas corrigées, elles servent de cibles aux Attack Plans. Le schéma des logs et le catalogue des `event_type` sont définis dans [CONTRACT.md](../CONTRACT.md) §7.

## 1. Démarrage

```bash
cp .env.example .env
docker compose up -d --build
```

| Service | URL |
|---|---|
| SupportDesk | http://localhost:3000 |
| Métriques | http://localhost:3000/metrics |
| Santé | http://localhost:3000/health |
| Prometheus | http://localhost:9090 |
| Grafana | http://localhost:3001 (identifiants `.env`) |

Logs JSON : volume `sentinelx-app-logs`, fichier `/var/log/app/app.json` dans le conteneur :

```bash
docker exec supportdesk tail -f /var/log/app/app.json
```

Sans Docker (Node ≥ 20) : `cd app && npm install && npm start` ; les logs vont dans `app/logs/app.json`.

La base est recréée à chaque démarrage du conteneur (pas de volume) et les sessions sont en mémoire (contrat §6).

## 2. Comptes du seed

| E-mail | Mot de passe | Rôle |
|---|---|---|
| admin@supportdesk.local | Admin_123 | admin |
| helpdesk@supportdesk.local | Help_123 | admin |
| jdupont@supportdesk.local | User_123 | user |
| mmartin, tchamberlain, kwhite, rlee, aperez, sbrown, nlindqvist @supportdesk.local | User_123 | user |

## 3. Endpoints

| Méthode | Route | Auth | Paramètres | Réponses | `event_type` |
|---|---|---|---|---|---|
| GET | `/` | — | — | 302 → `/login` | `http_request` |
| GET | `/login` | — | `error` (query) | 200 ; 302 → `/dashboard` si déjà connecté | `http_request` |
| POST | `/login` | — | `email`, `password` (corps) | 302 → `/dashboard` (succès) ou `/login?error=1` (échec) | `auth_success` / `auth_failure` |
| GET | `/logout` | — | — | 302 → `/login` | `logout` |
| GET | `/dashboard` | session | — | 200 | `dashboard_view` |
| GET | `/tickets` | session | `view`, `status`, `priority`, `sort`, `dir` (query) | 200 ; 500 si la requête SQL casse | `ticket_list` |
| POST | `/tickets/search` | session | `search` (corps) | 200 ; 500 | `ticket_search` |
| GET | `/tickets/:id` | session | `id` (chemin) | 200 ; 404 | `ticket_view` / `not_found` |
| GET | `/tickets/:id/export` | session | `id` (chemin) | 200 `text/plain` en pièce jointe ; 404 | `ticket_export` / `not_found` |
| POST | `/tickets/:id/comment` | session | `content` (corps) | 302 → `/tickets/:id` | `ticket_comment` |
| GET | `/profile` | session | — | 200 | `profile_view` |
| POST | `/profile` | session | `display_name`, `theme` (corps) | 302 → `/profile` | `profile_update` |
| GET | `/kb` | — | — | 301 → `/kb/` par `express.static` (non journalisé) | — |
| GET | `/kb/` | session | — | 200 | `kb_list` |
| GET | `/kb/view` | session | `doc` (query) | 200 ; 404 ; 500 si `doc` absent | `kb_view` / `not_found` |
| GET | `/kb/<fichier>.html` | **aucune** | — | 200 fichier brut (statique, non journalisé) | — |
| GET | `/admin` | admin | — | 200 ; 403 | `admin_view` / `access_denied` |
| POST | `/admin/fetch` | admin | `url` (corps) | 200 avec le contenu distant ou l'erreur ; 403 | `admin_fetch` / `access_denied` |
| GET | `/metrics` | — | — | 200 exposition Prometheus (non journalisé) | — |
| GET | `/health` | — | — | 200 `{"status":"ok"}` (non journalisé) | — |
| * | autre | — | — | 404 | `not_found` (`route` = `unmatched`) |

Toute route protégée sans session renvoie 302 → `/login` avec `unauthenticated_access` ; une route admin appelée par un utilisateur renvoie 403 avec `access_denied`. Un 404 produit par une route (`/tickets/999`) est journalisé `not_found` mais garde le motif de route et `resource_id`.

## 4. Surfaces d'attaque

| Faille | Endpoint | Cause | Trace dans les logs |
|---|---|---|---|
| Injection SQL | `GET /tickets` (`status`, `priority`, `sort`) | Concaténation dans `WHERE` / `ORDER BY` | `query` contient le payload décodé ; `server_error` avec le message SQLite si la requête casse |
| Injection SQL | `POST /tickets/search` | `LIKE '%${search}%'` | `body` contient le payload |
| IDOR | `GET /tickets/:id/export`, `GET /tickets/:id` | Aucun contrôle de propriétaire | `is_owner: false`, `resource_owner` ≠ `user`, statut 200 |
| Path traversal | `GET /kb/view?doc=` | `path.join` sur l'entrée | `query` contient `../` (décodé), `url` la forme encodée |
| SSRF | `POST /admin/fetch` | `fetch(url)` sans filtrage | `body` contient l'URL (`127.0.0.1`, `169.254.169.254`, `file:`) |
| XSS stockée | `POST /tickets/:id/comment`, `POST /profile` | Rendu `<%- %>` non échappé (`ticket-detail.ejs`, `layout.ejs`, `tickets.ejs`) | `body` contient `<script>`… |
| Brute force | `POST /login` | Aucun verrouillage ni délai | `auth_failure` en rafale ; `message` distingue `invalid_password` / `unknown_user` |
| Usurpation d'IP | toutes | `trust proxy` activé | `x_forwarded_for` non vide, `source_ip` ≠ `remote_addr` |
| KB sans authentification | `/kb/<fichier>.html` | `express.static` avant le routeur | non journalisé |

## 5. Instrumentation — choix techniques

- **Un événement par requête**, émis sur `finish` / `close` de la réponse : statut final, durée et identité sont connus, y compris après un login (session créée) ou un logout (identité capturée en début de requête).
- **Événements métier explicites** : chaque route renseigne `res.locals.logEvent`. Indispensable pour `auth_failure`, car l'échec renvoie le même 302 que le succès.
- **Priorité des types de résultat** (contrat §7.4) : `server_error` > types renseignés par la route parmi les types de résultat > `not_found` (404) > `access_denied` (403) > type de route > `http_request`.
- **Motif de route capturé au moment du match** (accesseur sur `req.route`) : Express réinitialise `req.baseUrl` quand une erreur remonte au gestionnaire global, ce qui aurait étiqueté `/tickets` comme `/`.
- **Écriture asynchrone** via un flux en ajout (contrat §7.2) : pas de blocage de la boucle d'événements sous charge.
- **Masquage récursif** des clés `pass`, `pwd`, `secret`, `token` dans `query` et `body` ; troncature à `LOG_MAX_FIELD_LENGTH`.
- `/metrics`, `/health` et les statiques existants sont montés avant le logger.
- Autres modifications : `app.js` exporte l'application (tests) et n'écoute que s'il est lancé directement ; `DB_PATH` configurable ; `x-powered-by` désactivé ; image exécutée en utilisateur `node` avec `HEALTHCHECK` ; arrêt propre sur `SIGTERM` (fin des requêtes en cours, vidage du flux de logs : coupure de 0,9 s au lieu de 11,6 s sur un `docker restart`, voir [non-functional-tests.md](non-functional-tests.md)) ; `better-sqlite3` 12.x (binaires précompilés Node 20 à 24).

Les choix concernant les métriques sont détaillés dans [monitoring.md](monitoring.md).
