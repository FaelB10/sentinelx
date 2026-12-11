# Monitoring — Prometheus et Grafana

Référence : [CONTRACT.md](../CONTRACT.md) §9 et §10.

## 1. Endpoint `/metrics`

- Généré par `prom-client` avec un **registre unique** (`app/middleware/metrics.js`), exposé en `text/plain; version=0.0.4; charset=utf-8`.
- Pourquoi `prom-client` plutôt qu'un format écrit à la main : le format texte est strict (lignes `# HELP` / `# TYPE`, échappement des labels, suffixes `_bucket` / `_sum` / `_count`, bucket `+Inf`) et Prometheus rejette silencieusement une exposition invalide. La bibliothèque officielle garantit la conformité ; un test vérifie en plus chaque ligne avec une expression régulière.
- `/metrics` et `/health` ne sont ni journalisés ni comptés.

## 2. Métriques

| Métrique | Type | Labels | Justification |
|---|---|---|---|
| `supportdesk_http_requests_total` | counter | `method`, `route`, `status_code` | Débit et taux d'erreur par route ; base de la plupart des panneaux |
| `supportdesk_http_request_duration_seconds` | histogram | `method`, `route` | Latence p50 / p95. Histogramme plutôt que summary : agrégeable côté Prometheus (`histogram_quantile`) et entre instances. Pas de `status_code` pour limiter le nombre de séries (× 10 buckets) |
| `supportdesk_auth_attempts_total` | counter | `result` | Signal direct du brute force, visible sans passer par Wazuh |
| `supportdesk_log_events_total` | counter | `event_type`, `level` | Même catalogue que les logs : relie un pic Grafana aux alertes Wazuh |
| `supportdesk_http_requests_in_flight` | gauge | — | Saturation pendant les tests de charge |
| `supportdesk_process_*`, `supportdesk_nodejs_*` | divers | — | Métriques par défaut (CPU, mémoire, event loop, GC), préfixées comme le reste |

Buckets de l'histogramme : 5 ms, 10 ms, 25 ms, 50 ms, 100 ms, 250 ms, 500 ms, 1 s, 2,5 s.

### Cardinalité

- `route` est le **motif** Express (`/tickets/:id`), jamais le chemin brut ; toute requête sans route vaut `unmatched`. Un scan gobuster de 10 000 chemins ajoute une seule série.
- Aucune IP, aucun utilisateur, aucun identifiant de ticket ni contenu saisi dans les labels : ces informations sont dans les logs.
- Les métriques sont mises à jour dans le même hook que l'écriture du log : un log écrit = un incrément de `supportdesk_log_events_total`.

## 3. Prometheus

`monitoring/prometheus/prometheus.yml` : job `supportdesk`, cible `supportdesk:3000`, `scrape_interval` 15 s, rétention 15 jours. Vérification : http://localhost:9090/targets → `supportdesk` en `UP`.

## 4. Grafana

- Source de données Prometheus et dashboard **provisionnés** (`monitoring/grafana/provisioning/`, `monitoring/grafana/dashboards/supportdesk.json`) : rien à configurer à la main, dashboard reproductible.
- Dashboard « SupportDesk - Observability » (dossier SentinelX) :

| Panneau | Requête |
|---|---|
| Requêtes par seconde | `sum(rate(supportdesk_http_requests_total[1m]))` |
| Ratio d'erreurs 5xx | 5xx / total sur 5 min |
| Échecs de connexion (5 min) | `sum(increase(supportdesk_auth_attempts_total{result="failure"}[5m]))` |
| Latence p95 | `histogram_quantile(0.95, …)` |
| Débit par route et statut | `sum by (route, status_code) (rate(…[1m]))` |
| Latence p50 / p95 par route | `histogram_quantile` par `route` |
| Tentatives d'authentification par résultat | `sum by (result) (rate(…[1m]))` |
| Taux d'erreurs 4xx et 5xx | filtres `status_code=~"4.."` / `"5.."` |
| Événements par `event_type` | `sum by (event_type) (rate(supportdesk_log_events_total[1m]))` |
| Requêtes en cours et heap | `supportdesk_http_requests_in_flight`, `supportdesk_nodejs_heap_size_used_bytes` |

Rangée « Signaux d'attaque », pour suivre une attaque en direct à côté des alertes Wazuh (seuils visuels alignés sur les règles de brute force et d'énumération) :

| Panneau | Requête | Seuil affiché |
|---|---|---|
| Échecs de connexion par minute | `sum(increase(supportdesk_auth_attempts_total{result="failure"}[1m]))` | 5 (règle 100101) |
| Ressources introuvables par minute | `sum(increase(supportdesk_log_events_total{event_type="not_found"}[1m]))` | 10 (règle 100301) |
| Accès refusés et non authentifiés | `access_denied`, `unauthenticated_access` par seconde | — |
| Erreurs 5xx par route | `sum by (route) (rate(…{status_code=~"5.."}[1m]))` (injections SQL qui échouent) | — |
| Événements WARN et ERROR par type | `sum by (event_type, level) (rate(supportdesk_log_events_total{level=~"WARN\|ERROR"}[1m]))` | — |

## 5. SLO et budget d'erreur

Deux objectifs simples, calculés par des règles d'enregistrement Prometheus (`monitoring/prometheus/rules/slo.yml`, vérifiées par `promtool check rules`) :

| SLO | Indicateur | Objectif | Budget d'erreur |
|---|---|---|---|
| Disponibilité | Part des requêtes qui ne renvoient pas de 5xx | 99,5 % | 0,5 % des requêtes |
| Latence | Part des requêtes servies en moins de 250 ms (bucket `le="0.25"` de l'histogramme) | 95 % | 5 % des requêtes |

| Série enregistrée | Sens |
|---|---|
| `supportdesk:availability:ratio_rate5m`, `…_rate1h` | Disponibilité mesurée sur 5 min et 1 h |
| `supportdesk:latency_under_250ms:ratio_rate5m`, `…_rate1h` | Part des requêtes rapides |
| `supportdesk:availability:error_budget_remaining_1h` | Budget restant sur 1 h : 1 = intact, 0 = épuisé, négatif = dépassé |
| `supportdesk:latency:error_budget_remaining_1h` | Idem pour la latence |
| `supportdesk:availability:burn_rate5m`, `…_1h` | Vitesse de consommation du budget (1 = au rythme autorisé) |

Alertes Prometheus (visibles dans http://localhost:9090/alerts, sans Alertmanager) : `SupportDeskAvailabilityBudgetFastBurn` quand le taux de consommation dépasse 14,4 sur 5 min et sur 1 h (seuil classique de « fast burn » : à ce rythme un budget mensuel serait épuisé en deux jours), `SupportDeskLatencyBudgetExhausted` quand le budget de latence d'une heure est dépassé depuis 5 min.

La fenêtre d'une heure est courte par rapport à un SLO de production (souvent 30 jours) : elle est choisie pour que la consommation du budget soit visible pendant une démonstration. Pendant l'injection SQL d'AP-02, chaque requête qui casse renvoie un 500 : le panneau « Budget d'erreur restant » baisse en direct pendant que Wazuh lève 100202.

Vérifié le 20/10/2026 sous Docker Engine (WSL Ubuntu 24.04) : cibles Prometheus `up`, dashboard présent et requêtes Grafana → Prometheus fonctionnelles.
