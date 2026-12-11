# Installation et exploitation de la pile complète

Un seul `docker-compose.yml` à la racine démarre les sept services du projet : application, supervision et détection. Référence : [CONTRACT.md](../CONTRACT.md) §3, §4, §6 et §15.3.

## 1. Prérequis

| Élément | Valeur |
|---|---|
| Docker | Engine ≥ 25 avec Compose ≥ 2.26 . Testé avec Docker Engine 29.9 / Compose 5.6 (WSL) et Docker Desktop 29.0.1 / Compose 2.40 (Windows 11) |
| Mémoire | 8 Go recommandés pour Docker ; mesuré : environ 2,6 Go utilisés par la pile (indexer 1,5 Go) |
| Noyau (Linux / WSL) | `vm.max_map_count` ≥ 262144 pour l'indexer Wazuh |
| Réseau | Accès Internet au **premier** démarrage seulement : images Docker et outil de génération des certificats Wazuh |
| Ports libres | 3000, 3001, 9090, 443, 9200, 1514, 1515, 55000 |
| Node.js (facultatif) | ≥ 22 pour lancer les tests et outils depuis l'hôte |

```bash
sudo sysctl -w vm.max_map_count=262144
echo "vm.max_map_count=262144" | sudo tee -a /etc/sysctl.conf
```

Sous Windows avec Docker Engine dans WSL : la machine virtuelle WSL s'arrête quand plus aucun terminal Ubuntu n'est ouvert, ce qui coupe toute la pile. Garder un terminal WSL ouvert pendant les mesures et la démonstration.

## 2. Démarrer

```bash
cp .env.example .env
docker compose up -d --wait
```

`--wait` rend la main quand tous les services sont `healthy`. Ordre garanti par les `depends_on` :

```
supportdesk ──healthy──> prometheus ──healthy──> grafana
wazuh.certs ──terminé──> wazuh.indexer ──healthy──> wazuh.manager ──healthy──> wazuh.dashboard
supportdesk ──démarré──> wazuh.manager
```

| Service | URL | Identifiants |
|---|---|---|
| SupportDesk | http://localhost:3000 | comptes du seed (`docs/endpoints.md`) |
| Métriques | http://localhost:3000/metrics | — |
| Prometheus | http://localhost:9090 | — |
| Grafana | http://localhost:3001 | `GF_SECURITY_ADMIN_USER` / `GF_SECURITY_ADMIN_PASSWORD` de `.env` |
| Wazuh dashboard | https://localhost | `admin` / `INDEXER_PASSWORD` (certificat auto-signé) |

Démarrage à froid sous Docker Desktop Windows (05/11/2026, `docker compose down -v` puis `up -d --wait`) : **51 s** jusqu'à ce que les 7 services soient `healthy`, dry-run réussi ensuite.

### Temps de démarrage mesurés (30/10/2026, WSL, 8 cœurs, 7,5 Go)

| Étape | Depuis zéro (`down -v`) |
|---|---|
| SupportDesk `healthy` | 7,9 s |
| Grafana `healthy` | 29,8 s |
| Certificats générés | 30,1 s |
| Indexer `healthy` | 30,4 s |
| Manager `healthy` (règles chargées, `app.json` lu) | 54,6 s |
| Dashboard Wazuh `healthy`, page de connexion servie | 70,2 s |

## 3. Composants

| Service | Image | Réseau | Rôle |
|---|---|---|---|
| `supportdesk` | build `app/` (`node:20-alpine`) | `sentinelx-net` | Application, logs JSON dans le volume `sentinelx-app-logs` |
| `prometheus` | `prom/prometheus:v3.5.0` | `sentinelx-net` | Scrape de `/metrics` toutes les 15 s, règles SLO (`monitoring/prometheus/rules/`) |
| `grafana` | `grafana/grafana:12.1.1` | `sentinelx-net` | Dashboard provisionné « SupportDesk - Observability » |
| `wazuh.certs` | `wazuh/wazuh-certs-generator:0.0.4` | `wazuh-net` | Génère une seule fois les certificats TLS dans le volume `wazuh-certs`, puis s'arrête |
| `wazuh.indexer` | `wazuh/wazuh-indexer:4.14.8` | `wazuh-net` | Stockage des alertes (heap 1 Go) |
| `wazuh.manager` | `wazuh/wazuh-manager:4.14.8` | `wazuh-net` | Lit `app.json` (volume monté en lecture seule sur `/var/log/sentinelx`), applique `wazuh/rules/sentinelx_rules.xml` |
| `wazuh.dashboard` | `wazuh/wazuh-dashboard:4.14.8` | `wazuh-net` | Interface des alertes |

Les certificats restent dans un volume Docker plutôt que dans le dépôt : l'indexer et le manager exigent des droits `0400` et des propriétaires précis (uid 1000 et 999) qu'un dossier monté depuis Windows ne conserve pas. Chaque service monte le dossier du volume en lecture seule, avec `nocopy: true` : sans cette option, Docker pré-remplirait le volume vide avec les certificats de démonstration de l'image indexer et le générateur ne s'exécuterait pas. Le générateur rend le dossier traversable (`chmod 755`), les fichiers restent en `0400`. Le montage fichier par fichier (`volume.subpath`) a été abandonné le 05/11/2026 : Docker Desktop sous Windows le refuse (`open /var/lib/docker/tmp/safe-mount...: not a directory`).

Fichiers de configuration Wazuh versionnés dans `wazuh/config/` : `wazuh_manager.conf` (configuration de référence de Wazuh 4.14.8, plus le `localfile` JSON de SupportDesk), `indexer/`, `dashboard/`, `certs.yml`.

## 4. Vérifier

```bash
docker compose ps
npm run dry-run
```

Le dry-run doit afficher `alerte : règle 100100, niveau 7` (voir [dry-run.md](dry-run.md)).

## 5. Opérations courantes

| Besoin | Commande |
|---|---|
| Recharger les règles après modification de `wazuh/rules/sentinelx_rules.xml` | `docker restart wazuh-manager` (le fichier est monté, pas copié) |
| Tester une ligne contre les règles | `docker exec -it wazuh-manager /var/ossec/bin/wazuh-logtest` |
| Suivre les logs applicatifs | `docker exec supportdesk tail -f /var/log/app/app.json` |
| Suivre les alertes | `docker exec wazuh-manager tail -f /var/ossec/logs/alerts/alerts.json` |
| Arrêter en gardant les données | `docker compose down` |
| Repartir de zéro (données, alertes, certificats) | `docker compose down -v` |
| Trafic de référence | `npm run traffic -- --duration 1800` |
| Mesures de performance / disponibilité | `npm run test:perf`, `npm run test:availability` |

## 6. Mots de passe

Les valeurs de `.env.example` sont celles de la configuration Docker officielle de Wazuh : publiques, donc **à changer avant la démonstration**. Trois comptes sont concernés, et chacun est référencé à plusieurs endroits (vérifié le 05/11/2026) :

| Compte | Rôle | Où il apparaît |
|---|---|---|
| `admin` (indexer) | Connexion au dashboard Wazuh, requêtes sur l'indexer | `.env` (`INDEXER_PASSWORD`), hachage dans `wazuh/config/indexer/internal_users.yml`, healthcheck de l'indexer (via `.env`) |
| `kibanaserver` (indexer) | Liaison dashboard → indexer | `docker-compose.yml` (`DASHBOARD_PASSWORD: kibanaserver`, **en dur**), hachage dans `internal_users.yml` |
| `wazuh-wui` (API du manager, port 55000) | Liaison dashboard → API, `wazuh/scripts/logtest-replay.py` | `.env` (`WAZUH_API_PASSWORD`) **et** `wazuh/config/dashboard/wazuh.yml` (`password:` **en dur**) |

Procédure (pile arrêtée) :

1. Choisir les nouveaux mots de passe. Celui de `wazuh-wui` doit respecter la politique de l'API Wazuh : 8 à 64 caractères avec majuscule, minuscule, chiffre et symbole.
2. Générer les hachages bcrypt de `admin` et `kibanaserver` :
   ```bash
   docker run --rm -it wazuh/wazuh-indexer:4.14.8 bash /usr/share/wazuh-indexer/plugins/opensearch-security/tools/hash.sh
   ```
   puis remplacer les deux champs `hash:` correspondants dans `wazuh/config/indexer/internal_users.yml`.
3. Mettre à jour `.env` (`INDEXER_PASSWORD`, `WAZUH_API_PASSWORD`), `docker-compose.yml` (`DASHBOARD_PASSWORD` du service `wazuh.dashboard`, idéalement remplacé par `${DASHBOARD_PASSWORD}` lu dans `.env`) et `wazuh/config/dashboard/wazuh.yml` (`password:` de `wazuh-wui`).
4. Redémarrer à froid (les utilisateurs de l'indexer ne sont initialisés qu'au premier démarrage) : `docker compose down -v && docker compose up -d --wait`, puis `npm run dry-run` et `bash wazuh/scripts/import-dashboard.sh` (le dashboard SentinelX est perdu avec `-v`).
5. Exporter les nouvelles valeurs avant d'utiliser les outils du volet Cyber : `INDEXER_PASSWORD` (`attacks/run-scenarios.py`, `import-dashboard.sh` le lit dans `.env`) et `WAZUH_API_PASSWORD` (`wazuh/scripts/logtest-replay.py`).
6. Vérifier qu'aucun mot de passe réel n'est commité : `.env` est ignoré par Git ; `internal_users.yml` ne contient que des hachages ; `wazuh.yml` et `docker-compose.yml` contiendront le nouveau mot de passe en clair tant qu'ils ne sont pas paramétrés, **ne pas les pousser** avec les vraies valeurs (CONTRACT.md §5.4).

## 7. Dépannage

| Symptôme | Cause probable | Action |
|---|---|---|
| `wazuh-manager` reste `unhealthy` | Règles invalides : le fichier entier est rejeté | `docker exec wazuh-manager grep -E "ERROR|CRITICAL" /var/ossec/logs/ossec.log` |
| Les logs arrivent mais aucune règle `sentinelx` ne se déclenche | Règle racine native prioritaire (86600, JSON avec `timestamp` et `event_type`) | Les règles racines doivent être filles de 86600 (`<if_sid>86600</if_sid>`) |
| L'indexer redémarre en boucle | `vm.max_map_count` trop bas ou mémoire insuffisante | Section 1 |
| `wazuh.certs` échoue au premier démarrage | Pas d'accès Internet pour télécharger l'outil | Relancer avec accès réseau ; les démarrages suivants n'en ont plus besoin |
| Toute la pile redémarre seule sous Windows | Arrêt de la VM WSL | Garder un terminal WSL ouvert |
