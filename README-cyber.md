# SentinelX -- Volet Cyber : guide de test complet

Ce document regroupe, dans l'ordre d'exécution, toutes les étapes et commandes pour valider le volet détection du projet. Il s'appuie sur les fichiers déjà livrés : `wazuh/rules/sentinelx_rules.xml`, `wazuh/samples/rules-test-lines.jsonl`, `attacks/attack-plans/`, `attacks/runbooks/`, `docs/`. Rien de tout cela n'a encore tourné dans un vrai Wazuh : chaque section est une étape de validation réelle, pas une formalité.

Remplacer `WAZUH_DIR` par le chemin local de `wazuh-docker/single-node` et `REPO` par la racine du dépôt SentinelX avant de copier les commandes.

```bash
export WAZUH_DIR=/chemin/vers/wazuh-docker/single-node
export REPO=/chemin/vers/le/depot/sentinelx
```

---

## 0. Prérequis

```bash
docker --version
docker compose version
git --version
```

| Élément | Valeur |
|---|---|
| RAM disponible | 8 à 12 Go pour la pile complète ; Wazuh seul environ 4 Go |
| Paramètre noyau (Linux) | `vm.max_map_count=262144` |

```bash
sudo sysctl -w vm.max_map_count=262144
echo "vm.max_map_count=262144" | sudo tee -a /etc/sysctl.conf
```

Sous Windows avec WSL2, exécuter la commande `sysctl` ci-dessus dans le terminal WSL2 (`wsl -d docker-desktop`).

---

## 1. Déployer Wazuh

```bash
git clone https://github.com/wazuh/wazuh-docker.git -b v4.14.3 "$WAZUH_DIR"
cd "$WAZUH_DIR"

# Certificats auto-signés
docker compose -f generate-indexer-certs.yml run --rm generator

# Démarrage (1 à 15 minutes selon la machine)
docker compose up -d
```

### Vérifications

```bash
docker compose ps
# Les trois services wazuh.manager, wazuh.indexer, wazuh.dashboard sont "running"

docker compose exec wazuh.manager /var/ossec/bin/wazuh-control status
# wazuh-analysisd, wazuh-remoted, etc. en "running"
```

Ouvrir `https://localhost` (accepter le certificat auto-signé) : la page de connexion Wazuh doit s'afficher.

### Changer les mots de passe par défaut

Copier `wazuh/config/wazuh-secrets.env.example` en `.env` dans `$WAZUH_DIR`, remplacer les valeurs `__A_CHANGER__`, puis :

```bash
docker compose down
docker compose up -d
```

Ne jamais committer ce `.env`.

- [ ] Les trois conteneurs sont `running`
- [ ] Le dashboard est accessible
- [ ] Les mots de passe par défaut sont changés

---

## 2. Prise en main avec `wazuh-logtest` et vérification des champs

Étape la plus importante : les règles livrées reposent sur des hypothèses à confirmer ici avant toute autre chose.

```bash
docker compose exec wazuh.manager /var/ossec/bin/wazuh-logtest
```

Coller une à une 3 ou 4 lignes de `wazuh/samples/supportdesk-app.json` (le fichier de logs réels fourni par le Dev). Pour chaque ligne, lire les trois phases affichées (pré-décodage, décodage, filtrage) et vérifier :

| Champ à vérifier | Pourquoi |
|---|---|
| `event_type` | Doit apparaître tel quel dans les champs décodés |
| `source_ip` | Doit apparaître tel quel |
| `user` | Champ statique de Wazuh : vérifier qu'il ressort sans conflit |
| `url` | Champ statique de Wazuh : idem |
| `is_owner` | Vérifier s'il ressort en `true`/`false` (chaîne) ou autrement |
| `remote_addr`, `x_forwarded_for` | Présents seulement si le contrat v0.2.0 est implémenté côté application |
| `endpoint` | Vérifier qu'il contient le chemin complet (pas tronqué par un préfixe de routeur) |

Noter tout écart avant de continuer : il faudra corriger les règles en conséquence (section 3) ou faire une PR sur `CONTRACT.md` avec le Dev.

- [ ] Logs réels testés dans `wazuh-logtest`
- [ ] Tous les champs du tableau confirmés ou écarts notés

---

## 3. Déployer et tester les règles

### Déploiement

```bash
cd "$REPO"
WAZUH_DIR="$WAZUH_DIR" ./wazuh/scripts/deploy-rules.sh
```

Équivalent manuel si besoin :

```bash
cd "$WAZUH_DIR"
docker compose cp "$REPO/wazuh/rules/sentinelx_rules.xml" wazuh.manager:/var/ossec/etc/rules/sentinelx_rules.xml
docker compose exec wazuh.manager chown --reference=/var/ossec/etc/rules/local_rules.xml /var/ossec/etc/rules/sentinelx_rules.xml
docker compose exec wazuh.manager chmod --reference=/var/ossec/etc/rules/local_rules.xml /var/ossec/etc/rules/sentinelx_rules.xml
docker compose exec wazuh.manager /var/ossec/bin/wazuh-analysisd -t
docker compose exec wazuh.manager /var/ossec/bin/wazuh-control restart
```

`wazuh-analysisd -t` doit se terminer sans erreur.

### Test des 28 cas unitaires

```bash
docker compose exec wazuh.manager /var/ossec/bin/wazuh-logtest
```

Coller une à une les lignes 1 à 28 de `wazuh/samples/rules-test-lines.jsonl`. Comparer la règle déclenchée (ou l'absence d'alerte) au tableau de `docs/detection.md` (section 5).

### Test des 5 lots à seuil (lignes 29 à 59)

Dans **la même session** `wazuh-logtest` (elle garde l'historique des événements), coller à la suite toutes les lignes d'un même lot :

| Lot | Règle visée | Comportement à observer |
|---|---|---|
| B1 | 100101 (brute force) | Après quel événement l'alerte apparaît-elle ? |
| B2 | 100102 (password spraying) | Idem |
| B3 | 100103 (succès après brute force) | Se déclenche-t-elle bien après B1 dans la même session ? |
| B4 | 100301 (énumération) | Après combien de 404 ? |
| B5 | 100403 (exfiltration) | Après combien d'exports ? |

### Test de la règle 100402 (rotation d'IP, jamais testée même en simulation)

Construire manuellement une courte série dans `wazuh-logtest` : plusieurs `auth_failure` avec le même `remote_addr` mais des `source_ip` différentes, en moins de 120 secondes, et vérifier le déclenchement.

- [ ] `wazuh-analysisd -t` sans erreur
- [ ] 28 cas unitaires conformes au tableau attendu (ou corrections notées)
- [ ] 5 lots testés, seuils réels observés
- [ ] 100402 testée manuellement

---

## 4. Brancher Wazuh sur les vrais logs de l'application

### Créer le volume (si pas déjà fait par la pile applicative)

```bash
docker volume create sentinelx-app-logs
```

### Monter le volume dans le manager

Copier `wazuh/config/docker-compose.override.yml` dans `$WAZUH_DIR` (fusionné automatiquement par Docker Compose).

### Configurer la lecture du fichier

Ajouter le contenu de `wazuh/config/ossec-localfile.xml` dans `<ossec_config>` de la configuration du manager (chemin exact à vérifier selon la version, généralement `single-node/config/wazuh_cluster/wazuh_manager.conf`), puis :

```bash
cd "$WAZUH_DIR"
docker compose restart wazuh.manager
```

### Vérifications

```bash
docker compose exec wazuh.manager grep -i sentinelx /var/ossec/logs/ossec.log
docker compose exec wazuh.manager ls -l /var/log/sentinelx/
```

### Test de bout en bout

Avec l'application démarrée (`docker compose up -d --build` à la racine du dépôt applicatif) :

```bash
curl -s -o /dev/null -d "email=admin@supportdesk.local&password=x" http://localhost:3000/login
```

Résultat attendu : une alerte `rule.id: 100100` avec `data.event_type: auth_failure` dans le dashboard, dans la minute qui suit.

- [ ] Fichier lu par le manager confirmé dans `ossec.log`
- [ ] Alerte 100100 obtenue sur un `curl` réel

---

## 5. Dry-run (`docs/dry-run.md`)

```bash
# Activer temporairement la règle 100900 dans wazuh/rules/sentinelx_rules.xml (décommenter),
# puis redéployer :
WAZUH_DIR="$WAZUH_DIR" ./wazuh/scripts/deploy-rules.sh

# Déclenchement
curl -s -o /dev/null -d "email=admin@supportdesk.local&password=wrong" http://localhost:3000/login
```

Répondre aux cinq questions de `docs/dry-run.md` section 3, puis faire reproduire la procédure par l'autre membre de l'équipe, seul, sur une stack lancée à froid :

```bash
docker compose down -v
docker compose up -d --build
```

Une fois validé, désactiver la règle 100900 (recommenter) et redéployer :

```bash
WAZUH_DIR="$WAZUH_DIR" ./wazuh/scripts/deploy-rules.sh
```

- [ ] Les 5 questions ont une réponse positive
- [ ] Reproduit seul par l'autre membre
- [ ] Règle 100900 désactivée après le test

---

## 6. Valider le contrat

Pas de commande : relecture à deux de `CONTRACT.md`, trancher les décisions D-01 à D-08 (notamment le sort de 100402, déjà choisi -- rotation d'IP -- à faire valider), remplir le tableau de la section 1.2, passer la version à 1.0.0.

- [ ] Décisions D-01 à D-08 tranchées
- [ ] Contrat en version 1.0.0

---

## 7. Exécuter les Attack Plans et runbooks

Pour chaque scénario : lire l'Attack Plan correspondant (`attacks/attack-plans/AP-0N-*.md`), exécuter les commandes du runbook (`attacks/runbooks/RB-0N-*.md`), vérifier l'alerte dans le dashboard, remplir le tableau "Résultat obtenu" du runbook.

### AP-01 / RB-01 -- Force brute

```bash
for p in password 123456 Admin123 admin P@ssw0rd Welcome1 qwerty letmein changeme Admin_1234; do
  curl -s -o /dev/null -d "email=admin@supportdesk.local&password=$p" http://localhost:3000/login
  sleep 1
done
```
Attendu : alerte 100101 après le 5e échec.

### AP-02 / RB-02 -- Injection SQL

```bash
BASE=http://localhost:3000
JAR=/tmp/cookies-rb02.txt
rm -f "$JAR"
curl -s -c "$JAR" -d "email=jdupont@supportdesk.local&password=User_123" "$BASE/login" -o /dev/null

curl -s -b "$JAR" -G "$BASE/tickets" --data-urlencode "status=open' OR '1'='1" -o /dev/null
curl -s -b "$JAR" -G "$BASE/tickets" --data-urlencode "status=x' UNION SELECT 1,2,3,4,5,6,7,8--" -o /dev/null
curl -s -b "$JAR" -d "search=printer' OR '1'='1" "$BASE/tickets/search" -o /dev/null
curl -s -b "$JAR" -G "$BASE/tickets" --data-urlencode "status='" -o /dev/null
```
Attendu : alertes 100200 (x2), 100201, 100202.

### AP-03 / RB-03 -- Traversée de chemin et énumération

```bash
BASE=http://localhost:3000
JAR=/tmp/cookies-rb03.txt
rm -f "$JAR"
curl -s -c "$JAR" -d "email=jdupont@supportdesk.local&password=User_123" "$BASE/login" -o /dev/null

curl -s -b "$JAR" -G "$BASE/kb/view" --data-urlencode "doc=../../../../etc/passwd" -o /dev/null
curl -s -b "$JAR" "$BASE/kb/view?doc=..%2f..%2f..%2f..%2fetc%2fpasswd" -o /dev/null

for p in admin.php .env backup.zip config phpmyadmin wp-login.php .git/config server-status api uploads old test hidden; do
  curl -s -o /dev/null -A "gobuster/3.6" "$BASE/$p"
done
```
Attendu : alertes 100210, 100211, puis 100301 après le 10e 404.

### AP-04 / RB-04 -- IDOR sur les exports

```bash
BASE=http://localhost:3000
JAR=/tmp/cookies-rb04.txt
rm -f "$JAR"
curl -s -c "$JAR" -d "email=jdupont@supportdesk.local&password=User_123" "$BASE/login" -o /dev/null

curl -s -b "$JAR" -o /dev/null "$BASE/tickets/1/export"   # témoin : ticket propre, pas d'alerte
curl -s -b "$JAR" -o /dev/null "$BASE/tickets/3/export"   # premier export d'autrui -> 100400
for id in 5 7 8 9 11; do
  curl -s -b "$JAR" -o /dev/null "$BASE/tickets/$id/export"
done
```
Attendu : alerte 100400 au 2e appel, alerte 100403 après le 5e export d'autrui.

### AP-05 / RB-05 -- SSRF via l'administration

```bash
BASE=http://localhost:3000
JAR=/tmp/cookies-rb05.txt
rm -f "$JAR"
curl -s -c "$JAR" -d "email=admin@supportdesk.local&password=Admin_123" "$BASE/login" -o /dev/null

curl -s -b "$JAR" -d "url=http://prometheus:9090/api/v1/targets" "$BASE/admin/fetch" -o /dev/null
curl -s -b "$JAR" -d "url=http://169.254.169.254/latest/meta-data/" "$BASE/admin/fetch" -o /dev/null
curl -s -b "$JAR" -d "url=file:///etc/hostname" "$BASE/admin/fetch" -o /dev/null
curl -s -b "$JAR" -d "url=https://example.com" "$BASE/admin/fetch" -o /dev/null   # témoin négatif
```
Attendu : alerte 100401 sur les trois premières cibles, aucune sur `example.com`.

### AP-06 / RB-06 -- Attaque enchaînée (compromission puis exfiltration)

```bash
BASE=http://localhost:3000
JAR=/tmp/cookies-rb06.txt
rm -f "$JAR"

for p in password 123456 Admin123 Welcome1 qwerty letmein Admin_123; do
  curl -s -o /dev/null -c "$JAR" -d "email=admin@supportdesk.local&password=$p" "$BASE/login"
  sleep 1
done

for id in 3 5 7 8 9 11 12 13 14 15; do
  curl -s -b "$JAR" -o /dev/null "$BASE/tickets/$id/export"
done
```
Attendu, dans l'ordre : 100101, puis 100103 (niveau 12), puis 100400, puis 100403.

- [ ] AP-01 à AP-06 exécutés
- [ ] Alertes attendues obtenues pour chacun
- [ ] Tableaux "Résultat obtenu" de chaque runbook remplis

---

## 8. Tests de sécurité (`docs/security-tests.md`)

```bash
# Absence de mot de passe en clair dans les logs
docker exec supportdesk grep -i "Admin_123\|User_123\|Help_123" /var/log/app/app.json
# Ne doit rien renvoyer

# Absence de secret versionné dans les règles et la config
grep -ri "password\|secret\|api.key" "$REPO/wazuh/rules/sentinelx_rules.xml" "$REPO/wazuh/config/"
# Ne doit rien renvoyer (en dehors des noms de variables dans wazuh-secrets.env.example)
```

Tests d'évasion (section 3 de `docs/security-tests.md`) :

```bash
# Rotation d'IP pendant un brute force (vérifier si 100402 se déclenche)
for ip in 203.0.113.50 203.0.113.51 203.0.113.52 203.0.113.53; do
  curl -s -o /dev/null -H "X-Forwarded-For: $ip" -d "email=admin@supportdesk.local&password=wrong$ip" http://localhost:3000/login
done

# Ralentissement (15 s entre chaque tentative, doit échapper à 100101)
for p in a b c d e; do
  curl -s -o /dev/null -d "email=admin@supportdesk.local&password=$p" http://localhost:3000/login
  sleep 15
done
```

- [ ] Aucun secret dans les logs ni dans la config versionnée
- [ ] Comportement face à la rotation d'IP et au ralentissement documenté

---

## 9. Calibration des seuils

À partir des résultats de la section 7, ajuster dans `wazuh/rules/sentinelx_rules.xml` les attributs `frequency`/`timeframe` des règles concernées (100101, 100102, 100301, 100402, 100403), puis redéployer :

```bash
WAZUH_DIR="$WAZUH_DIR" ./wazuh/scripts/deploy-rules.sh
```

- [ ] Seuils ajustés si nécessaire et redéployés

---

## 10. Script de trafic et mesure des faux positifs

Une fois le script de trafic du Dev figé (tag `traffic-v1.0`) :

```bash
cd "$REPO"
node tests/traffic/run.js --duration 30m   # commande exacte à adapter au script réel du Dev
```

Pendant et après la fenêtre, consulter le dashboard Wazuh et remplir `docs/alert-qualification-report.md` (tableau section 4) : pour chaque alerte générée, classification vrai/faux positif et justification.

- [ ] Fenêtre de 30 minutes exécutée, règles actives (100900 désactivée)
- [ ] Toutes les alertes classées dans le rapport
- [ ] Taux de faux positifs = 0 %, sinon correction puis nouvelle mesure

---

## 11. Finalisation (compose final et dashboard)

Transmettre au Dev le contenu de `wazuh/config/manager-handoff.md` pour la fusion du compose final.

### Export du dashboard

Dans l'interface Wazuh : Dashboards Management > Saved Objects, créer les 5 recherches sauvegardées listées dans `wazuh/dashboard/README.md`, puis exporter :

```
Dashboards Management > Saved Objects > sélectionner les objets "SentinelX - ..." > Export (NDJSON)
```

Placer le fichier obtenu dans `wazuh/dashboard/sentinelx-dashboard-export.ndjson`.

### Test de démarrage à froid du compose final

```bash
docker compose down -v
time docker compose up -d --build
docker compose ps
```

- [ ] Config transmise et intégrée par le Dev
- [ ] 5 recherches sauvegardées créées et exportées
- [ ] Démarrage à froid du compose final réussi

---

## 12. Bonus

### Dwell time (`docs/dwell-time.md`)

```bash
date -u +%Y-%m-%dT%H:%M:%S.%3NZ   # t_debut, avant de lancer un runbook
docker exec supportdesk tail -f /var/log/app/app.json   # relever t_log
```
Puis relever `t_alerte` dans le dashboard et remplir le tableau de `docs/dwell-time.md`.

### Décodeur GeoIP (`docs/geoip-enrichment.md`)

```bash
docker compose exec wazuh.manager /var/ossec/bin/wazuh-logtest
```
Coller une ligne de test et vérifier que `srcip` apparaît en plus de `source_ip` après ajout du décodeur d'alias.

### Chronologie d'incident

Après RB-06, dans le dashboard : filtrer `rule.groups: sentinelx AND data.source_ip: <IP relevée>`, trier par horodatage, reporter dans `docs/incident-timeline-template.md`.

- [ ] Dwell time mesuré sur au moins RB-01 et RB-06
- [ ] Décodeur GeoIP testé avec une IP publique réelle
- [ ] Chronologie d'incident remplie

---

## 13. Relecture croisée et démo

```bash
docker compose down -v
docker compose up -d --build
```

- [ ] Le Dev suit `docs/wazuh-setup.md` et `docs/dry-run.md` sans aide, sur une stack à froid
- [ ] 2 à 3 répétitions de la démo complète
- [ ] Plan B préparé (captures d'écran, logs déjà enregistrés) en cas de souci de démarrage de Wazuh le jour J