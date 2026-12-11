# Scénario de démonstration

Durée cible : 15 minutes. Faël présente l'application, la pile et la supervision ; Rayane présente les attaques et les alertes. Tout est rejoué depuis une pile démarrée à froid.

## 0. Avant de passer (T-15 min)

```bash
docker compose down -v
docker compose up -d --wait
npm run dry-run
```

Ouvrir dans le navigateur : SupportDesk (http://localhost:3000), Grafana (http://localhost:3001, dashboard « SupportDesk - Observability », plage « Last 15 minutes »), Wazuh (https://localhost, Threat Hunting filtré sur `rule.groups: sentinelx`). Lancer le trafic de référence en fond, il reste actif pendant toute la démo :

```bash
docker run -d --rm --name demo-traffic --network sentinelx-net -v "$PWD/tests/traffic:/traffic:ro" node:20-alpine node /traffic/traffic.js --target http://supportdesk:3000 --duration 1500 --quiet
```

## 1. Le problème et l'architecture — Faël, 2 min

- SupportDesk, application vulnérable, aucune visibilité au départ.
- Schéma du README : une seule commande, sept services, un volume de logs partagé entre l'application et Wazuh.
- Le contrat technique comme point de départ commun (`CONTRACT.md`).

## 2. Observabilité — Faël, 3 min

1. Une requête, un log : se connecter dans SupportDesk avec un mauvais mot de passe, montrer la ligne `auth_failure` (`docker exec supportdesk tail -1 /var/log/app/app.json`) : 302 et pas 401, mot de passe masqué, `request_id`.
2. `/metrics` brut, puis Grafana : débit par route (trafic de référence visible), latence p95, rangée SLO à 100 %.
3. Chiffres clés : 60 tests, 20/20 endpoints ; 0,5 ms de surcoût par requête ; coupure de 0,9 s sur un redémarrage.

## 3. Chaîne de détection — Faël puis Rayane, 2 min

`npm run dry-run` en direct : le même `request_id` de l'application jusqu'à l'alerte 100100 niveau 7, puis la même alerte dans le dashboard Wazuh.

## 4. Attaques — Rayane, 6 min

Rejouer les runbooks (`attacks/runbooks/`), un écran Wazuh et un écran Grafana côte à côte.

| Ordre | Scénario | Ce qu'on montre dans Wazuh | Ce qu'on montre dans Grafana |
|---|---|---|---|
| 1 | AP-01 brute force | 100100 puis 100101 (niveau 10), puis 100103 (12) après le bon mot de passe | Panneau « Échecs de connexion par minute » qui franchit le seuil de 5 |
| 2 | AP-02 injection SQL | 100200 / 100201 / 100202 | Erreurs 5xx par route, budget d'erreur de disponibilité qui baisse |
| 3 | AP-04 IDOR | 100400 puis 100403 | Rien : un export d'autrui est un 200 normal, seule la détection le voit |
| 4 | AP-03 / AP-05 si le temps le permet | 100210, 100401 | Ressources introuvables par minute |

Message clé : les métriques montrent qu'il se passe quelque chose (volume, erreurs, budget), Wazuh dit quoi, qui et d'où.

## 5. Qualité des alertes — Rayane, 1 min

Taux de faux positifs mesuré sur 30 minutes de trafic de référence (`docs/alert-qualification-report.md`, `docs/fp-measurement.md`) et pendant la démo : le trafic de fond n'a déclenché aucune alerte.

## 6. Limites et suite — les deux, 1 min

Contournements connus (rotation d'IP, attaque lente), règles une alerte par événement, pistes de durcissement.

## Plan B

| Incident | Repli |
|---|---|
| Wazuh ne démarre pas à temps | Captures du dry-run et des alertes (`docs/dry-run.md`), `alerts.json` d'une exécution précédente |
| Grafana vide | Prometheus directement (http://localhost:9090), requêtes du tableau de `docs/monitoring.md` |
| Machine trop lente | Démarrer la pile avant de passer, ne pas lancer sqlmap, se limiter aux scénarios 1 à 3 |
| WSL s'arrête | Garder un terminal Ubuntu ouvert pendant toute la présentation |
