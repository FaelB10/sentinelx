# Déploiement et branchement de Wazuh

Procédure de déploiement de Wazuh (Docker mono-nœud, version 4.14.x), de connexion aux logs de SupportDesk (décision D-01 du contrat) et de déploiement des règles. Les commandes sont tirées de la documentation officielle Wazuh et évoluent selon les versions : vérifier la page « Wazuh Docker deployment » de la documentation avant de les lancer.

Responsable : Cyber. Contrat de référence : `CONTRACT.md` (sections 3, 4, 6, 8, 11).

---

## 1. Prérequis

| Élément | Valeur |
|---|---|
| RAM disponible pour Docker | 8 Go minimum recommandés pour la pile complète ; Wazuh seul environ 4 Go |
| Docker Engine et Docker Compose v2 | `docker --version`, `docker compose version` |
| Git | `git --version` |
| Paramètre noyau (Linux) | `vm.max_map_count=262144` |

```bash
# Appliquer immédiatement
sudo sysctl -w vm.max_map_count=262144
# Rendre persistant
echo "vm.max_map_count=262144" | sudo tee -a /etc/sysctl.conf
```

Sous Windows avec WSL2, exécuter ces commandes dans le terminal WSL2.

Règle d'équipe : Wazuh ne tourne que sur une seule machine à la fois. Fermer les applications gourmandes avant le démarrage.

---

## 2. Déploiement de Wazuh (mono-nœud)

```bash
# Choisir le dernier tag 4.14.x (lister avec : git ls-remote --tags https://github.com/wazuh/wazuh-docker.git | grep 4.14)
git clone https://github.com/wazuh/wazuh-docker.git -b v4.14.3
cd wazuh-docker/single-node

# Générer les certificats auto-signés
docker compose -f generate-indexer-certs.yml run --rm generator

# Démarrer la pile (trois conteneurs : manager, indexer, dashboard)
docker compose up -d
```

Le démarrage prend de 1 à 15 minutes selon la machine. L'indexer démarre en environ une minute, le dashboard et le manager un peu plus tard.

| Vérification | Commande ou action | Résultat attendu |
|---|---|---|
| Conteneurs | `docker compose ps` | Les trois services sont `running` |
| Dashboard | Ouvrir `https://localhost` (accepter le certificat auto-signé) | Page de connexion Wazuh |
| Manager | `docker compose exec wazuh.manager /var/ossec/bin/wazuh-control status` | Services `wazuh-analysisd`, `wazuh-remoted`, etc. en `running` |
| Alertes natives | Dashboard, module Threat Hunting / Events | Des alertes natives du manager apparaissent |

Les identifiants par défaut sont visibles dans le `docker-compose.yml` de Wazuh (variables du dashboard et de l'indexer). **Les changer avant la démonstration** et ne jamais les versionner dans le dépôt.

Fichiers de configuration versionnés dans le dépôt SentinelX (dossier `wazuh/config/`) : `docker-compose.override.yml` et `ossec-localfile.xml` (section 3), ainsi que tout autre fichier de configuration modifié.

---

## 3. Brancher Wazuh sur les logs de SupportDesk (D-01)

Principe : le conteneur `supportdesk` écrit `/var/log/app/app.json` dans le volume nommé `sentinelx-app-logs`. Le manager Wazuh monte le même volume en lecture seule et lit le fichier avec un `localfile` au format JSON.

### 3.1 Volume partagé

Le volume est créé par la pile applicative. S'il n'existe pas encore :

```bash
docker volume create sentinelx-app-logs
```

Copier `wazuh/config/docker-compose.override.yml` dans `wazuh-docker/single-node/` (il est fusionné automatiquement avec le compose Wazuh). Son contenu :

```yaml
services:
  wazuh.manager:
    volumes:
      - sentinelx-app-logs:/var/log/sentinelx:ro

volumes:
  sentinelx-app-logs:
    external: true
```

Si Docker Compose signale que le volume existe mais n'a pas été créé par Compose, c'est un simple avertissement : le volume est bien partagé.

### 3.2 Lecture du fichier par le manager

Ajouter dans la configuration du manager, à l'intérieur de `<ossec_config>`, le fragment `wazuh/config/ossec-localfile.xml` :

```xml
<localfile>
  <log_format>json</log_format>
  <location>/var/log/sentinelx/app.json</location>
</localfile>
```

Dans le dépôt `wazuh-docker`, la configuration du manager est un fichier monté par le compose (généralement `single-node/config/wazuh_cluster/wazuh_manager.conf`). Vérifier le chemin exact dans le `docker-compose.yml` de la version retenue. Puis redémarrer le manager :

```bash
docker compose restart wazuh.manager
```

### 3.3 Vérification de la lecture

```bash
# Le journal du manager doit mentionner l'analyse du fichier
docker compose exec wazuh.manager grep -i sentinelx /var/ossec/logs/ossec.log

# Le fichier est visible dans le conteneur
docker compose exec wazuh.manager ls -l /var/log/sentinelx/
```

Test de bout en bout (application démarrée) :

```bash
curl -s -o /dev/null -d "email=admin@supportdesk.local&password=x" http://localhost:3000/login
```

Résultat attendu : un événement avec `data.event_type = auth_failure` apparaît dans Wazuh (dashboard, recherche `data.event_type: auth_failure`). Si la règle 100100 est déployée, l'alerte porte l'identifiant de règle 100100.

---

## 4. Déployer les règles personnalisées

Les règles sont versionnées dans `wazuh/rules/sentinelx_rules.xml`. Copie dans le conteneur avec les mêmes propriétaire et droits que le fichier `local_rules.xml` existant, test de syntaxe, puis redémarrage :

Le script `wazuh/scripts/deploy-rules.sh` enchaîne les quatre commandes ci-dessous :

```bash
WAZUH_DIR=/chemin/vers/wazuh-docker/single-node ./wazuh/scripts/deploy-rules.sh
```

Équivalent manuel :

```bash
# Depuis wazuh-docker/single-node, avec REPO = chemin du dépôt SentinelX
docker compose cp "$REPO/wazuh/rules/sentinelx_rules.xml" wazuh.manager:/var/ossec/etc/rules/sentinelx_rules.xml

docker compose exec wazuh.manager chown --reference=/var/ossec/etc/rules/local_rules.xml /var/ossec/etc/rules/sentinelx_rules.xml
docker compose exec wazuh.manager chmod --reference=/var/ossec/etc/rules/local_rules.xml /var/ossec/etc/rules/sentinelx_rules.xml

# Test de la configuration et des règles (doit se terminer sans erreur)
docker compose exec wazuh.manager /var/ossec/bin/wazuh-analysisd -t

# Prise en compte
docker compose exec wazuh.manager /var/ossec/bin/wazuh-control restart
```

Le répertoire `/var/ossec/etc` du manager est persistant dans la configuration Docker standard (volume nommé) : les règles copiées survivent à un redémarrage du conteneur, mais pas à une recréation complète des volumes. Toute modification de règle repasse donc par cette procédure à partir du dépôt, qui reste la source de vérité.

---

## 5. Tester avec wazuh-logtest

`wazuh-logtest` évalue un log contre le décodeur et les règles sans avoir à redémarrer la pile.

```bash
docker compose exec wazuh.manager /var/ossec/bin/wazuh-logtest
```

1. Coller une ligne de `wazuh/samples/rules-test-lines.jsonl` (ou de `wazuh/samples/supportdesk-app.json`) puis valider.
2. Lire les trois phases : pré-décodage, décodage (champs extraits), filtrage (règle déclenchée et niveau).
3. Pour une règle à seuil (brute force, scan), coller plusieurs lignes de suite dans la même session : la session conserve l'historique des événements.

Résultat à contrôler à chaque ligne : le décodeur est bien `json`, `event_type` et `source_ip` apparaissent dans les champs, la règle attendue est déclenchée avec le bon niveau. Le détail des cas de test est dans `docs/detection.md`.

---

## 6. Dépannage

| Symptôme | Cause probable | Action |
|---|---|---|
| L'indexer redémarre en boucle | `vm.max_map_count` trop bas ou RAM insuffisante | Appliquer le paramètre noyau (section 1), libérer de la mémoire |
| Dashboard inaccessible juste après le démarrage | Démarrage encore en cours | Attendre quelques minutes, suivre `docker compose logs -f wazuh.dashboard` |
| Aucune alerte venant de l'application | Fichier non lu ou volume non monté | Sections 3.1 à 3.3 : vérifier le montage, le `localfile`, `ossec.log` |
| Logs lus mais aucune règle ne se déclenche | JSON non conforme au contrat ou règle non chargée | `wazuh-logtest` sur la ligne réelle, `wazuh-analysisd -t` sur les règles |
| Erreur au chargement des règles | XML invalide ou droits de fichier incorrects | `wazuh-analysisd -t`, recopier les droits de `local_rules.xml` |
| Règle à seuil qui ne se déclenche pas | Seuil trop haut ou `timeframe` trop court, champ `same_field` absent | Rejouer le lot de lignes dans la même session `wazuh-logtest`, ajuster |
| `volume ... declared as external, but could not be found` | Pile applicative jamais démarrée | `docker volume create sentinelx-app-logs` |
