# Tests fonctionnels et couverture

Référence : [CONTRACT.md](../CONTRACT.md) §14.

## 1. Exécution

```bash
cd app && npm install && cd ..
npm test
npm run test:coverage
```

- Outil : exécuteur intégré `node:test` et `fetch` natif (décision D-03), sans dépendance de test. Node ≥ 22 pour lancer la suite (motifs de fichiers de `--test`).
- Emplacement : `tests/functional/`.
- Chaque fichier démarre l'application sur un port éphémère, avec une base SQLite **en mémoire** (seed rejoué) et un fichier de log temporaire : les fichiers sont indépendants et ne touchent ni la base ni les logs réels.
- Chaque test vérifie la réponse HTTP **et** la ligne de log correspondante, retrouvée par l'en-tête `X-Request-Id`.

## 2. Taux de couverture des endpoints

Définition du contrat : endpoints testés / endpoints cartographiés ([endpoints.md](endpoints.md)).

| Endpoint | Testé | Cas couverts |
|---|---|---|
| `GET /` | ✅ | redirection |
| `GET /login` | ✅ | formulaire, `error=1`, déjà connecté |
| `POST /login` | ✅ | succès, mauvais mot de passe, compte inconnu, `X-Forwarded-For`, masquage |
| `GET /logout` | ✅ | destruction de session, utilisateur journalisé |
| `GET /dashboard` | ✅ | sans session, nominal |
| `GET /tickets` | ✅ | liste, `view=mine`, filtres et tri, injection → 500 |
| `POST /tickets/search` | ✅ | nominal, `UNION` → 500 |
| `GET /tickets/:id` | ✅ | propriétaire, 404, anonyme |
| `GET /tickets/:id/export` | ✅ | propriétaire, ressource d'autrui (`is_owner: false`), 404, anonyme |
| `POST /tickets/:id/comment` | ✅ | ajout et affichage |
| `GET /profile` | ✅ | nominal, anonyme |
| `POST /profile` | ✅ | mise à jour, valeurs par défaut |
| `GET /kb`, `GET /kb/` | ✅ | redirection statique, liste |
| `GET /kb/view` | ✅ | document, 404, traversal, `doc` absent → 500 |
| `GET /kb/<fichier>.html` | ✅ | servi sans authentification |
| `GET /admin` | ✅ | utilisateur → 403, anonyme, admin |
| `POST /admin/fetch` | ✅ | utilisateur → 403, fetch réussi, URL invalide |
| `GET /metrics` | ✅ | format, catalogue, compteurs |
| `GET /health` | ✅ | statut |
| Route inconnue | ✅ | 404 `unmatched` |

**Couverture des endpoints : 20 / 20 = 100 %.**

## 3. Tests de conformité de l'instrumentation (§14.2)

| Exigence | Test |
|---|---|
| Validité JSON, schéma, types | `every log line written during the suite matches the contract schema` (toutes les lignes produites par la suite) |
| Catalogue `event_type` | idem, liste fermée de 20 valeurs |
| Masquage | mot de passe de login, clés `token` / `secret` ; aucun mot de passe du seed dans les logs |
| Unicité | un `request_id` unique par ligne, identique à l'en-tête `X-Request-Id` |
| `auth_failure` malgré le 302 | `POST /login with a wrong password…` |
| `/metrics` | content-type 0.0.4, syntaxe de chaque ligne, présence des métriques §9.2, motifs de route, `unmatched`, compteurs d'authentification et d'événements, exclusion de `/metrics` |
| Troncature | `query`, `body`, `url` à 2048 caractères |

## 3 bis. Trafic de référence (`traffic.test.js`)

Le script de trafic ([traffic.md](traffic.md)) est lui-même testé : 8 s à 40 req/s sur les 10 comptes. Le test vérifie qu'il n'obtient que des réponses attendues, couvre les parcours principaux, garde une IP par compte et ne produit **aucun** événement suspect (`auth_failure`, `not_found`, `access_denied`, `server_error`, `unauthenticated_access`, `admin_fetch`, export d'un ticket d'autrui). Sans cette garantie, la mesure des faux positifs serait biaisée par construction.

Mesure réelle du 01/11/2026 sur la pile complète : 30 minutes, 9 010 requêtes, **0 alerte Wazuh** ([fp-measurement.md](fp-measurement.md)).

Contrôle croisé du 29/10/2026 : les expressions régulières des 13 règles Wazuh à événement unique de la branche `cyber` ont été appliquées aux 1813 lignes d'un trafic de 45 s : **aucune correspondance**.

## 4. Couverture du code

Mesure du 29/10/2026, Node 24.12, `npm run test:coverage` : **60 tests, 60 réussis**.

| Fichier | Lignes | Branches | Fonctions |
|---|---|---|---|
| app/app.js | 86.17 % | 71.43 % | 66.67 % |
| app/database/db.js | 100 % | 25.00 % | 100 % |
| app/database/seed.js | 100 % | 75.00 % | 100 % |
| app/middleware/auth.js | 100 % | 100 % | 100 % |
| app/middleware/logger.js | 97.90 % | 84.13 % | 85.71 % |
| app/middleware/metrics.js | 96.61 % | 83.33 % | 100 % |
| app/routes/admin.js | 100 % | 100 % | 100 % |
| app/routes/auth.js | 100 % | 92.86 % | 100 % |
| app/routes/kb.js | 100 % | 100 % | 100 % |
| app/routes/profile.js | 100 % | 87.50 % | 100 % |
| app/routes/tickets.js | 100 % | 92.86 % | 100 % |
| **Total** | **97.45 %** | **86.00 %** | **90.48 %** |

Non couvert : le bloc de lancement direct (`app.listen` et arrêt propre sur `SIGTERM`, testés par `tests/non-functional/availability.sh` dans Docker), `logger.close` et la branche d'erreur du handler `/metrics`.

## 5. Vérification d'intégration

```bash
docker compose up -d --build
curl -s localhost:3000/health
curl -s -o /dev/null -d "email=admin@supportdesk.local&password=x" localhost:3000/login
docker exec supportdesk tail -1 /var/log/app/app.json
```

Attendu : conteneur `supportdesk` `healthy`, une ligne `auth_failure`, cible Prometheus `supportdesk` `UP`, série `supportdesk_auth_attempts_total{result="failure"}` visible dans Grafana. Vérifié le 20/10/2026, puis le 29/10/2026 avec `npm run dry-run` (étapes application).
