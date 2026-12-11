# Enrichissement GeoIP / réputation d'IP

Bonus du sujet ("Implement GeoIP/IP reputation enrichment on the alerts"). Important à savoir avant de s'y engager : dans Wazuh 4.x en déploiement Docker standard, le GeoIP **ne peut pas servir à déclencher une règle** (le champ `srcgeoip` n'existe pas au moment où les règles s'exécutent) ; il **enrichit l'alerte après coup**, côté indexer, pour affichage et recherche dans le dashboard. Deux approches possibles, de la plus simple à la plus complète.

## Pourquoi ce n'est pas un champ de règle

Le géociblage dépend historiquement d'un manager compilé avec `USE_GEOIP=yes` (hors du cadre de l'image Docker officielle) : sans cette compilation spécifique, `srcgeoip`/`dstgeoip` ne sont jamais renseignés par `analysisd`, donc une règle qui les testerait ne se déclencherait jamais. L'enrichissement standard dans l'architecture indexer (OpenSearch) a lieu après la génération de l'alerte, via un pipeline d'ingestion côté indexer, et porte donc sur l'affichage et la recherche, pas sur la détection elle-même.

Conséquence pour ce projet : le GeoIP n'ajoute **aucune alerte supplémentaire** et ne remplace aucune règle existante ; c'est un enrichissement d'affichage dans le dashboard.

Limite supplémentaire propre à ce projet : nos adresses sont des IP de test factices (`203.0.113.0/24`, `198.51.100.0/24`, `192.0.2.0/24`, plage documentaire RFC 5737) ou des adresses privées (bridge Docker) : **aucune ne sera géolocalisée par une base GeoIP réelle**. La démonstration de l'enrichissement nécessitera donc d'injecter, pour ce seul usage, quelques événements avec une IP publique réelle (par exemple la propre IP publique du poste de démonstration) plutôt que les IP de test habituelles.

## Option recommandée pour ce projet : pipeline d'ingestion côté indexer

1. Dans l'image Wazuh indexer/Filebeat, le pipeline d'ingestion Wazuh (`/usr/share/filebeat/module/wazuh/alerts/ingest/pipeline.json` côté `wazuh.manager`/Filebeat, ou équivalent côté indexer selon la version 4.14.x) applique déjà un processeur GeoIP sur les champs nommés `srcip`/`data.srcip` suivant une convention de nommage.
2. Notre champ est `data.source_ip`, pas `data.srcip` : sans action, le pipeline standard ne l'enrichira pas.
3. Deux choix :
   - **a. Renommer le champ exposé à Wazuh** : ajouter un décodeur qui recopie `source_ip` vers un champ `srcip` reconnu par le pipeline (solution la plus proche des exemples officiels), en gardant `source_ip` pour les règles existantes (`<same_field>`, `<different_field>` continuent de fonctionner sur `source_ip`).
   - **b. Étendre le pipeline d'ingestion** (`pipeline.json`) pour ajouter un processeur `geoip` explicite sur `data.source_ip`, sans dépendre de la convention `srcip`. Plus propre, mais modifie un fichier interne à l'installation Wazuh (non versionné par défaut).

L'option a est recommandée pour ce projet : elle reste dans `wazuh/decoders/`, versionnée normalement, sans toucher à la configuration interne de Filebeat.

```xml
<!-- wazuh/decoders/sentinelx_decoders.xml -->
<decoder name="sentinelx-srcip-alias">
  <parent>json</parent>
  <use_own_name>yes</use_own_name>
  <regex offset="after_parent">"source_ip":"(\S+?)"</regex>
  <order>srcip</order>
</decoder>
```

À tester impérativement avec `wazuh-logtest` : vérifier que `source_ip` continue d'apparaître normalement (pour les règles existantes) ET que `srcip` apparaît en plus (pour l'enrichissement).

4. Vérifier dans l'indexer que la base GeoLite2 est bien provisionnée (c'est le comportement par défaut de l'image indexer récente ; à confirmer selon la version exacte retenue).
5. Dans le dashboard, les champs `GeoLocation.country_name`, `GeoLocation.city_name`, etc. doivent apparaître sur les nouvelles alertes dont `srcip` est une adresse IP publique.

## Réputation d'IP (au-delà du GeoIP)

Non couverte nativement par Wazuh sans module additionnel. Piste simple compatible avec ce projet : une petite liste statique d'IP "connues malveillantes" (incluant par exemple les IP utilisées dans les runbooks d'attaque, pour la démonstration), vérifiée par un décodeur ou une règle `<list>` Wazuh (`<list field="srcip" lookup="match_key">etc/lists/sentinelx-bad-ips</list>`), qui ajoute une alerte dédiée quand une source déjà vue en attaque revient.

## Statut

- [ ] Décodeur d'alias `srcip` écrit et testé en `wazuh-logtest`
- [ ] Vérifié que les règles existantes (`same_field: source_ip`, etc.) ne sont pas affectées
- [ ] Démonstration réalisée avec une IP publique réelle (pas les plages de test RFC 5737/privées)
- [ ] Champs `GeoLocation.*` visibles dans le dashboard sur ces événements
