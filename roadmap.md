# Roadmap : Sentinel X (SupportDesk)

> **Mission** : rendre l'application SupportDesk observable (logs JSON + métriques Prometheus + Grafana), puis détecter des attaques en temps réel avec Wazuh, et mesurer la qualité des alertes (taux de faux positifs).

## Légende

| Tag | Signification |
|---|---|
| **[DEV]** | Responsable : personne programmation / web / design |
| **[CYBER]** | Responsable : personne cybersécurité |
| **[ENSEMBLE]** | Travail à deux (décision ou validation commune) |
| X | Bloquant : le reste en dépend |
| ⏱ | Échéance à renseigner (check-in / rendu) |

Cases à cocher : `[ ]` à faire, `[x]` fait.

---

## Vue d'ensemble

| Phase | Objectif | Livrable principal | ⏱ Échéance |
|---|---|---|---|
| **0** | Mise en place | Dépôt, rôles, app qui tourne | ____ |
| **1** | Étape 1 : Getting Started | `CONTRACT.md`, app V1, Wazuh connecté, premières règles | ____ |
| **2** | Étape 2 : Attaques et détections | 3 Attack Plans, runbooks, règles XML, script de trafic | ____ |
| **3** | Étape 3 : Finalisation et démo | docker-compose final, rapport de qualification, démo live | ____ |
| **Bonus** | Aller plus loin | Au choix | – |

---

## Répartition des rôles

| | **DEV** | **CYBER** |
|---|---|---|
| **Responsable de** | Application instrumentée (logs JSON, `/metrics`), tests fonctionnels et de charge, Prometheus + Grafana, docker-compose final, script de trafic, README, support visuel de la démo | Wazuh (déploiement, décodeur, règles XML), Attack Plans, runbooks, mapping MITRE ATT&CK, attaques, qualification des alertes, dashboard Wazuh |
| **Fournit à l'autre** | Logs réels dès que la V1 est prête, cartographie des endpoints, correctifs d'instrumentation demandés | Liste des événements et champs requis par les règles, endpoints à risque, scénarios d'attaque |
| **Doit comprendre au minimum** | Pipeline Wazuh : log → décodeur → règle → alerte | Express, ordre des middlewares, format des métriques Prometheus |

**Moments à faire à deux** : `CONTRACT.md`, dry-run, validation des Attack Plans, préparation de la démo.

---

## Phase 0 : Mise en place (jour 1)

- [ ] **[ENSEMBLE]** Créer le dépôt Git commun et inviter les deux membres
- [ ] **[ENSEMBLE]** Choisir la méthode de collaboration (branches, pull requests relues par l'autre, tableau de tâches)
- [ ] **[ENSEMBLE]** Fixer un point rapide quotidien (10 à 15 min)
- [ ] **[ENSEMBLE]** Créer la structure du dépôt (voir plus bas) et le premier commit
- [ ] **[DEV]** Décompresser `supportdesk.zip`, lancer `docker compose up --build -d`, vérifier `curl -i http://localhost:3000`
- [ ] **[CYBER]** Préparer la machine pour Wazuh (RAM 8 à 12 Go pour la stack complète, `vm.max_map_count=262144` sous Linux)
- [ ] **[ENSEMBLE]** Lire le code de l'application (routes, middlewares, base, sessions)
- [ ] **[ENSEMBLE]** Cartographier les endpoints dans `docs/endpoints.md` (méthode, paramètres URL et corps, authentification)

### Structure du dépôt

```
sentinelx/
├── CONTRACT.md
├── README.md
├── docker-compose.yml
├── app/                    # SupportDesk instrumentée [DEV]
├── monitoring/             # prometheus.yml, dashboards Grafana [DEV]
├── wazuh/                  # décodeurs, règles XML, config localfile [CYBER]
├── attacks/
│   ├── attack-plans/       # [CYBER] validés par les deux
│   └── runbooks/           # [CYBER]
├── tests/                  # fonctionnels, non fonctionnels, trafic
└── docs/                   # endpoints.md, rapport de qualification, etc.
```

---

## Phase 1 : Étape 1, Getting Started

### 1.1 Contrat technique `CONTRACT.md` (en premier, à deux)

Rien d'autre ne démarre avant sa validation par les deux membres. Il est relu au premier check-in.

- [ ] **[ENSEMBLE]** Schéma des logs : chaque champ documenté (type, exemple, signification) : `timestamp`, `level`, `event_type`, `source_ip`, `user`, `endpoint`, `method`, `status_code`, `message`, `query`, `body`, et tout champ ajouté
- [ ] **[ENSEMBLE]** Liste fermée des `event_type` (par exemple `auth_failure`, `auth_success`, `http_request`, `access_export`, `admin_action`, `error_500`)
- [ ] **[ENSEMBLE]** Chemin du fichier de log et volume Docker partagé
- [ ] **[ENSEMBLE]** Comment les logs arrivent à Wazuh (volume monté, agent, etc.)
- [ ] **[ENSEMBLE]** Ports (app 3000, Prometheus 9090, Grafana 3001, dashboard Wazuh 443), réseaux Docker, variables d'environnement
- [ ] **[ENSEMBLE]** Métriques exposées : noms, types, labels
- [ ] **[ENSEMBLE]** Politique `source_ip` : `X-Forwarded-For` (falsifiable) ou IP du bridge Docker
- [ ] **[ENSEMBLE]** Règle : jamais de mot de passe en clair dans les logs
- [ ] **[ENSEMBLE]** Valider et committer `CONTRACT.md` à la racine

### 1.2 Axe Instrumentation **[DEV]**

- [ ] Implémenter `middleware/logger.js` (un événement JSON par ligne), monté après la session et avant les routeurs
- [ ] Émettre `auth_failure` / `auth_success` depuis `routes/auth.js` (l'échec de login renvoie un 302, pas un 401)
- [ ] Logger le corps (`body`) avec masquage du mot de passe, et toutes les entrées utilisateur (query, corps)
- [ ] Logger l'utilisateur de la session, et pour l'export de ticket : demandeur + propriétaire
- [ ] Instrumenter le gestionnaire d'erreurs (`app.js`) pour les 500
- [ ] Ajouter `prom-client` (registre unique) et l'endpoint `/metrics`, vérifier avec `curl`
- [ ] Définir les métriques : requêtes par méthode / route / statut, durée (histogramme), échecs d'authentification (utiliser le pattern de route comme label, pas le chemin brut)
- [ ] Ajouter Prometheus (`prometheus.yml`) et Grafana au compose, premier dashboard
- [ ] Suite de tests fonctionnels sur les endpoints critiques, avec **taux de couverture documenté**
- [ ] Documentation : application et tests

### 1.3 Axe Détection **[CYBER]**

- [ ] Déployer Wazuh mono-nœud (vérifier la documentation officielle avant les commandes), accéder au dashboard
- [ ] Se familiariser : injecter des logs, explorer l'interface, repérer les règles natives
- [ ] Configurer la lecture d'un fichier de log JSON et le décodeur JSON
- [ ] S'entraîner sur les jeux de logs du sujet (authentification, attaques web, scans)
- [ ] Écrire les premières règles personnalisées (id ≥ 100000) et les tester avec `wazuh-logtest`
- [ ] Documentation : outil de détection

### 1.4 Jonction **[ENSEMBLE]**

- [ ] Brancher Wazuh sur les logs réels de la V1
- [ ] Vérifier qu'une règle se déclenche sur un vrai événement de l'application
- [ ] Corriger les écarts avec le contrat (un JSON non conforme ne déclenche aucune règle, sans erreur)

### Livrables de la phase 1

- [ ] `CONTRACT.md` versionné à la racine
- [ ] Application V1 (logs JSON + `/metrics`)
- [ ] Wazuh déployé et connecté aux logs
- [ ] Quelques règles testées
- [ ] Documentation : application, tests, outil de détection
- [ ] Tests fonctionnels avec taux de couverture

---

## Phase 2 : Étape 2, Attaques et détections

### 2.1 Dry-run de la chaîne de détection **[ENSEMBLE]**

- [ ] Un log émis par l'application est bien reçu par Wazuh
- [ ] L'`event_type` attendu est visible dans les champs du log reçu
- [ ] Au moins une règle personnalisée se déclenche sur un événement simulé
- [ ] Une alerte apparaît dans le dashboard, avec la bonne sévérité et la bonne source
- [ ] L'autre membre reproduit le résultat (procédure écrite)

> Le dry-run valide la plomberie, pas la pertinence des règles.

### 2.2 Attaques **[CYBER]** (validation par **[DEV]**)

Règle d'or : attaques **uniquement sur l'instance Docker locale**, aucune cible tierce, aucun scan hors périmètre.

- [ ] **[ENSEMBLE]** Convenir de la méthode de collaboration pour cette phase
- [ ] **[CYBER]** Rédiger **au moins 3 Attack Plans** avec le template imposé : Rules of engagement, Scope, Attack vectors, Tools used, Success criteria, Stop criteria, MITRE ATT&CK mapping
- [ ] **[ENSEMBLE]** Valider chaque Attack Plan **avant** de lancer l'attaque
- [ ] **[CYBER]** Exécuter les attaques et rédiger un runbook par scénario (commandes, observations, alertes)
- [ ] **[CYBER]** Écrire une règle XML par motif d'attaque distinct, avec seuils (`frequency` / `timeframe`), sévérité et contexte
- [ ] **[CYBER]** Itérer sur les règles pour améliorer la couverture

Scénarios proposés (à adapter) :

| # | Scénario | Endpoint(s) concerné(s) | MITRE (à vérifier) |
|---|---|---|---|
| 1 | Brute force du login | `POST /login` | T1110 |
| 2 | Injection SQL | `GET /tickets`, `POST /tickets/search` | T1190 |
| 3 | Traversée de chemin / énumération | `GET /kb/view` | T1190 / T1595.003 |
| 4 (option) | Accès non autorisé aux exports (IDOR) | `GET /tickets/:id/export` | à définir |
| 5 (option) | SSRF via l'administration | `POST /admin/fetch` | à définir |

### 2.3 Observabilité et trafic **[DEV]** (conseil de **[CYBER]**)

- [ ] Ajouter les événements manquants demandés par les règles (et mettre à jour `CONTRACT.md`)
- [ ] Écrire le **script de trafic réaliste** : outil cible, volume et durée définis et partagés, IP variées via `X-Forwarded-For`, reconnexion après redémarrage
- [ ] **[CYBER]** Définir ce qu'est un trafic « normal » (parcours utilisateur, rythme) pour servir de référence aux faux positifs
- [ ] Poursuivre les tests fonctionnels
- [ ] Tests non fonctionnels : performance et disponibilité **[DEV]**, sécurité **[CYBER]**
- [ ] (Utile) Générateur de logs avec ratio attaque / normal pour régler les seuils

### Livrables de la phase 2

- [ ] 3 Attack Plans minimum, écrits et validés
- [ ] Un runbook reproductible par scénario
- [ ] Règles Wazuh XML, chacune ciblant un motif distinct
- [ ] Alertes fonctionnelles (seuils pertinents, sévérité, contexte)
- [ ] Script de trafic réaliste
- [ ] Tests non fonctionnels : performance, sécurité, disponibilité

---

## Phase 3 : Étape 3, Finalisation et démonstration

### 3.1 Stabilisation

- [ ] **[DEV]** Consolider le `docker-compose.yml` final (app + Prometheus + Grafana + Wazuh), reproductible
- [ ] **[DEV]** Versionner la configuration Prometheus et le dashboard Grafana (provisioning)
- [ ] **[DEV]** Tests de charge finaux : `/metrics` et logs sous charge
- [ ] **[CYBER]** Configurer le dashboard Wazuh : filtres par sévérité, chronologie, type d'événement, source
- [ ] **[CYBER]** Versionner règles, Attack Plans et runbooks

### 3.2 Mesure de qualité

- [ ] **[ENSEMBLE]** Figer le script de trafic (la mesure n'est valable que s'il est stable et reproductible)
- [ ] **[CYBER]** Mesurer le taux de faux positifs sur la durée convenue
- [ ] **[CYBER]** Qualifier chaque alerte : vrai / faux positif, avec justification de chaque faux positif
- [ ] **[CYBER]** Rédiger le **rapport de qualification des alertes**
- [ ] **[ENSEMBLE]** Ajuster les règles si nécessaire, puis refaire la mesure

### 3.3 Documentation

- [ ] **[DEV]** Documentation d'installation et d'usage (application + monitoring)
- [ ] **[CYBER]** Documentation d'usage de la détection
- [ ] **[ENSEMBLE]** Relecture croisée : chacun suit la procédure de l'autre sur une stack lancée à froid

### 3.4 Démo live

- [ ] **[ENSEMBLE]** Écrire le scénario de démo (ordre, durée, qui parle)
- [ ] **[DEV]** Support de présentation et dashboards lisibles
- [ ] **[CYBER]** Narration des attaques et des alertes
- [ ] **[ENSEMBLE]** Répéter 2 à 3 fois depuis une stack lancée à froid
- [ ] **[ENSEMBLE]** Préparer un plan B (captures d'écran, logs pré-enregistrés)

### Livrables de la phase 3

- [ ] Dépôt Git complet (code, configuration, documentation, scripts, runbooks)
- [ ] docker-compose final reproductible
- [ ] Application instrumentée sous charge
- [ ] Éléments de monitoring et de détection versionnés
- [ ] Tests fonctionnels et non fonctionnels finalisés
- [ ] Documentation d'installation et d'usage
- [ ] Dashboard Wazuh configuré
- [ ] Rapport de qualification des alertes
- [ ] Présentation avec démonstration en direct

---

## Bonus (si tout le reste est terminé)

| Bonus | Proposé à |
|---|---|
| Mesure du temps de détection (dwell time) par scénario | CYBER |
| Scénario d'attaque enchaîné (authentification → exfiltration), chaque étape détectée | CYBER |
| Contournement de sa propre règle (rotation d'IP, ralentissement, encodage), puis durcissement | ENSEMBLE |
| Healthchecks et `depends_on: condition: service_healthy`, mesure du démarrage à froid | DEV |
| SLO simples sur les métriques Prometheus et suivi de l'error budget pendant une attaque | DEV |
| Enrichissement GeoIP / réputation d'IP sur les alertes | CYBER |
| Playbook de triage par règle personnalisée | CYBER |
| Middleware de corrélation alerte ↔ métrique ↔ log | ENSEMBLE |
| Reconstitution de la chronologie d'un incident | CYBER |

---

## Méthode de collaboration

- Une branche par axe (`feat/instrumentation`, `feat/detection`), pull requests relues par l'autre membre
- Tout changement de format de log passe par une modification du `CONTRACT.md`, validée par les deux
- Une seule machine fait tourner Wazuh au quotidien ; décider dans le contrat de la méthode d'acheminement des logs si deux machines sont utilisées
- Tableau de tâches avec un responsable par carte

---

## Risques principaux

| Risque | Parade |
|---|---|
| Contrat flou ou modifié sans prévenir : les règles ne se déclenchent plus, sans erreur | Toute modification du format passe par `CONTRACT.md` |
| Wazuh découvert trop tard | **[CYBER]** le déploie dès la phase 0 |
| Trafic de test avec une seule IP | Varier `X-Forwarded-For` dans les scripts |
| Script de trafic instable pendant la mesure | Le figer avant de lancer la mesure |
| Silo de compétences | Relecture croisée, les deux savent relancer la stack et expliquer la chaîne |
| Mot de passe loggé en clair | Masquage dans le middleware, vérifié en revue |
| Attaque hors périmètre | Règles d'engagement dans chaque Attack Plan, cible = instance Docker locale uniquement |