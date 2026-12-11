# SentinelX

> Projet réalisé à Epitech Nice, republié ici en une seule version, sans l'historique de travail.
>
> **Équipe :** Faël Baadi (développement et observabilité) et Rayane (détection).
>
> **Rôle de Faël :** application instrumentée, métriques, Grafana, tests, trafic de référence, pile Docker.

![Aperçu](docs/apercu.webp)

> Observe. Detect. Defend.

SupportDesk, une application interne de tickets, subit des activités suspectes sans que personne ne les voie. SentinelX la rend observable (logs JSON, métriques Prometheus, Grafana) et y branche une détection active des attaques connues (Wazuh).

| Volet | Responsable | Contenu |
|---|---|---|
| Dev / Observabilité | Faël | Application instrumentée, métriques, Grafana, tests, trafic de référence, pile Docker |
| Cyber / Détection | Rayane | Wazuh, règles, Attack Plans, runbooks, qualification des alertes |

## Démarrage

Prérequis : Docker Engine ≥ 25 avec Compose ≥ 2.26, 8 Go de mémoire, `vm.max_map_count=262144` (détail dans [docs/deployment.md](docs/deployment.md)).

```bash
cp .env.example .env
docker compose up -d --wait
npm run dry-run
```

Environ 70 s depuis zéro. Le dry-run doit finir par `alerte : règle 100100, niveau 7`.

| Service | URL |
|---|---|
| SupportDesk | http://localhost:3000 |
| Métriques | http://localhost:3000/metrics |
| Prometheus | http://localhost:9090 |
| Grafana | http://localhost:3001 |
| Wazuh | https://localhost |

## Architecture

```
clients, trafic, attaques
          │
          ▼
   supportdesk:3000 ──/metrics──► prometheus:9090 ──► grafana:3001
          │                         (règles SLO)
          │ une ligne JSON par requête
          ▼
   volume sentinelx-app-logs (app.json)
          │ lecture seule
          ▼
   wazuh.manager ──► wazuh.indexer ──► wazuh.dashboard:443
   (sentinelx_rules.xml)
```

## Tests et outils

```bash
cd app && npm install && cd ..
npm run test:coverage
```

| Commande | Rôle |
|---|---|
| `npm test` | Tests fonctionnels (`tests/functional/`, 60 tests, 20/20 endpoints) |
| `npm run traffic -- --duration 1800` | Trafic de référence (figé : tag `traffic-v1.0`) |
| `npm run test:perf` | Performance avec et sans instrumentation, `/metrics` sous charge |
| `npm run test:availability` | Démarrage à froid, redémarrage et recréation sous trafic |
| `npm run dry-run` | Chaîne log → Wazuh → alerte de bout en bout |

## Documentation

Contrat et organisation
- [CONTRACT.md](CONTRACT.md) — contrat technique partagé
- [roadmap.md](roadmap.md) — feuille de route

Application et observabilité
- [docs/deployment.md](docs/deployment.md) — installation, exploitation, dépannage de la pile complète
- [docs/endpoints.md](docs/endpoints.md) — cartographie des endpoints, surfaces d'attaque, choix d'instrumentation
- [docs/monitoring.md](docs/monitoring.md) — métriques, Prometheus, Grafana, SLO
- [docs/test-coverage.md](docs/test-coverage.md) — tests fonctionnels et couverture
- [docs/traffic.md](docs/traffic.md) — script de trafic de référence
- [docs/non-functional-tests.md](docs/non-functional-tests.md) — performance et disponibilité
- [docs/fp-measurement.md](docs/fp-measurement.md) — mesure brute des faux positifs

Détection
- [docs/wazuh-setup.md](docs/wazuh-setup.md), [docs/detection.md](docs/detection.md)
- [docs/dry-run.md](docs/dry-run.md) — dry-run de la chaîne de détection
- [attacks/](attacks/) — Attack Plans et runbooks
- [docs/alert-qualification-report.md](docs/alert-qualification-report.md), [docs/security-tests.md](docs/security-tests.md)

Binôme
- [docs/demo.md](docs/demo.md) — scénario de démonstration
