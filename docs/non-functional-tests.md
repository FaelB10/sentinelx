# Tests non fonctionnels — performance et disponibilité

Référence : [CONTRACT.md](../CONTRACT.md) §14.3. Volet Dev : performance et disponibilité. Les tests de sécurité relèvent du volet Cyber.

Résultats bruts versionnés dans `tests/non-functional/results/`.

---

## 1. Performance

### 1.1 Méthode

```bash
npm run test:perf
```

`tests/non-functional/performance.js` démarre l'application dans un processus séparé, deux fois par point de mesure :

- **baseline** : même code, avec le logger et le module de métriques remplacés par des fonctions vides au chargement (`tests/non-functional/lib/no-instrumentation.js`, qui intercepte `require`). Aucun fichier de `app/` n'est modifié : seul l'effet de l'instrumentation est mesuré ;
- **instrumented** : l'application livrée.

Pour chaque variante et chaque niveau de concurrence (1, 10, 50 clients) : 5 s de chauffe, puis 20 s de charge, 3 répétitions, médiane retenue. Les clients sont authentifiés et parcourent en boucle `/dashboard`, `/tickets`, `/tickets/:id`, `/tickets?status=…`, `/kb/`, `/kb/view`, `/profile`. Pendant la variante instrumentée, `/metrics` est interrogé chaque seconde et chaque ligne est validée au format Prometheus. À la fin, le nombre de lignes de log écrites est comparé au nombre de requêtes.

Variables : `PERF_CONCURRENCY` (défaut `1,10,50`), `PERF_DURATION` (20), `PERF_WARMUP` (5), `PERF_RUNS` (3).

### 1.2 Résultats (29/10/2026)

Machine : Intel Core Ultra 5 226V, 8 cœurs, Windows 11, Node 24.12, application et client sur la même machine, base SQLite en mémoire.

| Clients | Variante | Débit (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | Erreurs |
|---|---|---|---|---|---|---|
| 1 | baseline | 581 | 1.48 | 3.14 | 4.33 | 0 |
| 1 | instrumentée | 453 | 2.05 | 3.57 | 4.64 | 0 |
| 10 | baseline | 519 | 18.26 | 31.37 | 47.49 | 0 |
| 10 | instrumentée | 416 | 22.40 | 37.37 | 67.14 | 0 |
| 50 | baseline | 534 | 92.83 | 124.85 | 186.19 | 0 |
| 50 | instrumentée | 503 | 98.81 | 137.49 | 174.66 | 0 |

| Contrôle sous charge | Résultat |
|---|---|
| Lignes de log écrites / requêtes servies | 25 228 / 25 228, 25 079 / 25 079, 30 218 / 30 218 : **aucune perte** |
| Scrapes `/metrics` valides | 60 / 60 |
| Temps de réponse maximal de `/metrics` | 41.8 ms, 92.7 ms, 49.9 ms selon la charge |
| Erreurs HTTP | 0 sur environ 175 000 requêtes |

### 1.3 Lecture

- Le coût de l'instrumentation est d'environ **0,4 à 0,6 ms par requête** (p50 à 1 client : 1,48 → 2,05 ms) : sérialisation JSON de l'événement, écriture dans le flux, mise à jour de quatre métriques et génération du `request_id`.
- En relatif : +10 à +19 % sur le p95, −6 à −22 % de débit maximal. Le débit plafonne vers 500 req/s dans les deux variantes : la limite vient de l'application (SQLite synchrone et rendu EJS sur un seul thread), pas de l'instrumentation.
- Rapporté à l'usage prévu (trafic de référence à 5 req/s, soit 1 % de la capacité mesurée), le surcoût est négligeable.
- L'écriture asynchrone (contrat §7.2) ne perd aucune ligne, même à 50 clients simultanés.
- `/metrics` reste valide et répond en moins de 100 ms sous charge : aucun risque de scrape rejeté ou en dépassement du `scrape_timeout` (10 s par défaut).

---

## 2. Disponibilité

### 2.1 Méthode

```bash
npm run test:availability
```

`tests/non-functional/availability.sh` (Docker, à lancer depuis la racine, dans WSL ou sous Linux) :

1. **Démarrage à froid** : `docker compose down`, puis `docker compose up -d` chronométré jusqu'à la première réponse HTTP, l'état `healthy`, Grafana prêt et le premier scrape Prometheus réussi (`up{job="supportdesk"} == 1`).
2. **Trafic de référence** pendant 150 s, depuis un conteneur `node:20-alpine` sur le réseau `sentinelx-net`.
3. **Perturbations** sous trafic : `docker restart supportdesk`, puis 30 s plus tard `docker compose up -d --force-recreate supportdesk` (redéploiement). Chaque fois, mesure du temps jusqu'au retour de `/health`.
4. **Contrôles** : le fichier `app.json` du volume continue de grossir (logs conservés malgré la recréation du conteneur), Prometheus scrape de nouveau, le script de trafic a repris seul (reconnexion) sans réponse inattendue.

### 2.2 Résultats (29/10/2026, Docker Engine sous WSL Ubuntu 24.04)

| Mesure | Avant correctif | Après correctif |
|---|---|---|
| Démarrage à froid : première réponse HTTP | 7.4 s | 7.5 s |
| Démarrage à froid : conteneur `healthy` | 7.5 s | 7.7 s |
| Démarrage à froid : Grafana prêt / premier scrape | 8.4 s / 8.5 s | 8.6 s / 8.6 s |
| Interruption lors d'un `docker restart` | **11.6 s** | **0.9 s** |
| Interruption lors d'une recréation du conteneur | **13.2 s** | **3.0 s** |
| Logs conservés après perturbation | oui | oui (954 → 1549 lignes) |
| Trafic : réponses inattendues | 0 | 0 |
| Trafic : coupures détectées / toutes rétablies | 2 / oui | 2 / oui |
| Trafic : sessions perdues puis reconnectées | 8 | 8 |
| Débit du trafic sur la fenêtre | 5.006 req/s | 5.006 req/s |

Le démarrage à froid mesure la pile applicative (app, Prometheus, Grafana), images déjà construites. La pile complète avec Wazuh sera mesurée à l'étape 3.

### 2.3 Correctif apporté

Constat : un simple redémarrage coupait le service plus de 11 s. Node tourne en PID 1 dans le conteneur et n'avait pas de gestionnaire de `SIGTERM` : Docker attendait son délai de 10 s avant d'envoyer `SIGKILL`.

Correctif (`app/app.js`) : à la réception de `SIGTERM` ou `SIGINT`, le serveur cesse d'accepter des connexions, ferme les connexions inactives, termine les requêtes en cours, vide le flux de logs (`logger.close`) puis sort ; un garde-fou force la sortie après 5 s. La coupure tombe à 0,9 s et la dernière ligne de log n'est plus perdue lors d'un arrêt.

### 2.4 Comportements à connaître

- Après un redémarrage, les sessions en mémoire sont perdues : les utilisateurs repassent par `/login` (8 événements `unauthenticated_access` attendus dans la fenêtre). Le script de trafic gère ce cas ; aucune règle Wazuh ne porte sur `unauthenticated_access`.
- `docker restart` conserve la base SQLite du conteneur ; une recréation la remet au seed (contrat §6). Les identifiants des tickets restent identiques, seuls les commentaires ajoutés sont perdus.
- Le fichier de logs est dans le volume nommé : il survit aux recréations, ce qui permet à Wazuh de poursuivre sa lecture sans perte.

---

## 3. Charge finale sur la pile complète

### 3.1 Méthode

```bash
npm run test:load
```

`tests/non-functional/full-stack-load.sh` envoie le trafic de référence à un débit élevé (cible `LOAD_RATE`, défaut 100 req/s, pendant `LOAD_DURATION`, défaut 180 s) contre la pile complète en fonctionnement (Wazuh compris). Il compare ensuite les lignes écrites par l'application aux événements reçus par `wazuh-analysisd` (`wazuh-analysisd.state`), relève les événements perdus et les alertes SupportDesk, et vérifie toutes les 15 s que Prometheus scrape toujours l'application.

### 3.2 Résultats (01/11/2026, WSL, pile complète démarrée à froid)

| Mesure | Valeur |
|---|---|
| Requêtes servies | 15 053 en 180 s |
| Débit atteint | 83,6 req/s (cible 100 : 10 utilisateurs qui attendent chacun leur réponse, soit environ 120 ms par requête au total côté client) |
| Réponses inattendues / erreurs réseau | 0 / 0 |
| Lignes de log écrites / événements reçus par Wazuh | 15 053 / 15 054 (l'écart d'une unité est un événement interne du manager) |
| Événements perdus par `wazuh-analysisd` | **0** |
| Alertes SupportDesk | 0 (trafic normal) |
| Contrôles du scrape Prometheus | 12, aucun échec |

À 17 fois le débit de référence, la chaîne de détection suit sans perte et le trafic normal ne déclenche aucune alerte. La mesure de faux positifs sur 30 minutes est dans [fp-measurement.md](fp-measurement.md).

