# Script de trafic de référence

Référence : [CONTRACT.md](../CONTRACT.md) §13 (décision D-02). Ce script simule l'usage **normal** de SupportDesk. Il sert de référence pour mesurer le taux de faux positifs des règles Wazuh : il ne doit produire aucune alerte.

## 1. Lancer

Depuis l'hôte (Node ≥ 20) :

```bash
npm run traffic -- --target http://localhost:3000 --duration 1800 --report tests/traffic/report.json
```

Depuis un conteneur, sans Node sur l'hôte (même réseau que l'app) :

```bash
docker run --rm --network sentinelx-net -v "$PWD/tests/traffic:/traffic" node:20-alpine node /traffic/traffic.js --target http://supportdesk:3000 --duration 1800 --report /traffic/report.json
```

Code de sortie : `0` si toutes les réponses étaient attendues, `1` sinon (détail dans `unexpected` du rapport).

## 2. Paramètres figés (D-02)

| Paramètre | Valeur | Option |
|---|---|---|
| Outil | Script Node sans dépendance, `tests/traffic/traffic.js`, version 1.0.0 | — |
| Utilisateurs simulés | 10, les 10 comptes du seed (8 `user`, 2 `admin`) | `--users` |
| Débit | 5 requêtes par seconde au total (limiteur global, une requête toutes les 200 ms) | `--rate` |
| Durée de la mesure | 1800 s (30 min) | `--duration` |
| Graine aléatoire | 42 : même suite d'actions par utilisateur à chaque exécution | `--seed` |
| Sources | Une IP fixe par compte, `198.51.100.21` à `198.51.100.30` (TEST-NET-2, RFC 5737), envoyée en `X-Forwarded-For` | — |
| User-Agent | `SentinelX-Traffic/1.0` | — |
| Reconnexion | Erreur réseau : nouvel essai avec attente de 1 s à 5 s ; session perdue (redirection vers `/login`) : nouvelle connexion | — |

Les comptes, IP et mots de passe sont ceux du seed : le script ne contient aucun secret réel.

## 3. Parcours simulé

Chaque utilisateur se connecte, enchaîne 20 à 60 actions tirées au hasard (pondérées), se déconnecte, puis recommence jusqu'à la fin de la durée.

| Action | Poids | Requêtes | `event_type` |
|---|---|---|---|
| Connexion | à chaque session | `POST /login`, `GET /dashboard`, `GET /tickets?view=mine` | `auth_success`, `dashboard_view`, `ticket_list` |
| Tableau de bord | 18 | `GET /dashboard` | `dashboard_view` |
| Liste de tickets | 22 | `GET /tickets` avec `view`, `status`, `priority`, `sort`, `dir` tirés parmi les valeurs de l'interface | `ticket_list` |
| Consultation | 20 | `GET /tickets/:id` d'un ticket vu dans une liste | `ticket_view` |
| Recherche | 10 | `POST /tickets/search` avec un mot courant (printer, vpn, outlook…) | `ticket_search` |
| Export | 5 | `GET /tickets/:id/export` d'un ticket **dont l'utilisateur est l'auteur** | `ticket_export` (`is_owner: true`) |
| Commentaire | 3 | `POST /tickets/:id/comment` sur un de ses tickets, puis consultation | `ticket_comment` |
| Profil | 5 + 2 | `GET /profile`, `POST /profile` (nom affiché, thème) | `profile_view`, `profile_update` |
| Base de connaissances | 5 + 7 | `GET /kb/`, `GET /kb/view?doc=` d'un document existant | `kb_list`, `kb_view` |
| Administration | 3 (admins seulement) | `GET /admin` | `admin_view` |
| Déconnexion | fin de session | `GET /logout` | `logout` |

## 4. Ce que le script ne fait jamais, et pourquoi

Chaque exclusion évite une règle de détection précise, sinon le trafic « normal » produirait des faux positifs par construction.

| Exclu | Règle évitée |
|---|---|
| Mot de passe erroné | 100100 (échec d'authentification) |
| Ticket ou document inexistant (404) | 100310, 100301 |
| Page admin pour un compte `user` (403) | 100404 |
| Export du ticket d'un autre utilisateur | 100400, 100403 (IDOR) |
| `POST /admin/fetch` | 100401 (SSRF) |
| Apostrophes, balises ou `../` dans les textes saisis | 100200, 100201, 100210, 100220 |
| User-Agent d'outil de scan | 100300 |

Limite assumée : chaque requête porte un `X-Forwarded-For`, comme le prévoit la politique `source_ip` (§7.6). La règle 100402 (en-tête présent) se déclencherait donc sur tout le trafic : elle reste désactivée ou devient une règle de rotation d'IP (même `remote_addr`, plusieurs `source_ip` sur des échecs). Le script n'utilise qu'une IP par compte, donc ne fait jamais tourner les IP.

## 5. Garanties testées

`tests/functional/traffic.test.js` lance 8 s de trafic à 40 req/s contre l'application et vérifie :

- les 10 comptes se connectent et le débit demandé est atteint ;
- toutes les réponses sont des 200 ou des 302 attendus, sans erreur réseau ;
- les parcours principaux sont couverts ;
- aucune ligne ne porte un `event_type` suspect (`auth_failure`, `unauthenticated_access`, `access_denied`, `not_found`, `server_error`, `admin_fetch`), aucun export d'un ticket d'autrui, toutes les lignes sont `INFO` et conformes au schéma ;
- chaque compte garde une seule `source_ip`, dans la plage prévue.

## 6. Rapport

Avec `--report`, le script écrit un JSON : paramètres, IP utilisées, début et fin, débit atteint, nombre de requêtes par action et par statut, connexions et déconnexions, sessions perdues, erreurs réseau, coupures (début / reprise) et réponses inattendues. Ce rapport accompagne chaque mesure de faux positifs.

## 7. Gel avant la mesure

1. Rayane relit le parcours (sections 3 et 4) : c'est sa définition du trafic normal.
2. On pose le tag Git `traffic-v1.0` sur le commit validé.
3. La mesure est lancée depuis ce tag, sur une pile démarrée à froid. Toute modification du script après le tag invalide la mesure.
