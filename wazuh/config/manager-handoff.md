# Configuration Wazuh à intégrer au docker-compose.yml final

Destiné à Faël pour la fusion des composes (J6-J7, `CONTRACT.md` section 15.3). Récapitule ce qui doit entrer dans le compose final, en plus de ce qui existe déjà dans `wazuh/config/` (`docker-compose.override.yml`, `ossec-localfile.xml`).

## 1. Services à ajouter au compose final

Reprendre les trois services du compose Wazuh mono-nœud (`wazuh.manager`, `wazuh.indexer`, `wazuh.dashboard`), images épinglées à la version validée (`docs/wazuh-setup.md`), avec :

- le montage du volume `sentinelx-app-logs:/var/log/sentinelx:ro` sur `wazuh.manager` (contenu de `docker-compose.override.yml`) ;
- le montage de `wazuh/rules/sentinelx_rules.xml` dans `/var/ossec/etc/rules/` du manager (en plus de la procédure `deploy-rules.sh`, pour que le compose final soit autosuffisant sans script manuel) ;
- les variables d'environnement du fichier `wazuh-secrets.env.example` (section 5.3 et 5.4 du contrat : vraies valeurs dans un `.env` non versionné).

## 2. Healthcheck proposé pour `wazuh.manager`

Pour le bonus `depends_on: condition: service_healthy` (et pour fiabiliser le démarrage à froid) :

```yaml
healthcheck:
  test: ["CMD-SHELL", "/var/ossec/bin/wazuh-control status | grep -q 'wazuh-analysisd is running'"]
  interval: 30s
  timeout: 10s
  retries: 10
  start_period: 120s
```

`start_period` à 120 s car le manager met du temps à démarrer après l'indexer.

## 3. Ordre de démarrage

`wazuh.indexer` démarre avant `wazuh.manager` et `wazuh.dashboard`. Si `supportdesk` a besoin de ne pas écrire tant que Wazuh n'est pas prêt à lire (facultatif pour ce projet, les logs restent dans le volume jusqu'à lecture) : pas de dépendance stricte requise, le volume partagé découple les deux cycles de vie.

## 4. Points restant à vérifier ensemble avant le compose final

- Nom exact des variables d'environnement Wazuh dans la version retenue (`docs/wazuh-setup.md` section 5, à confirmer au déploiement).
- Chemin exact du fichier de configuration du manager dans le compose Wazuh (varie selon les versions) pour y injecter `ossec-localfile.xml`.
- RAM nécessaire sur la machine qui exécutera le compose final (8 à 12 Go, contrat section 3.3).
