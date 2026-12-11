# Dry-run de la chaîne de détection

Validation de bout en bout avant le passage en mode attaque (étape 2). Référence : `CONTRACT.md` section 8.4, plan de route J2. Ce document valide la plomberie (log, réception, règle, alerte), pas la pertinence des règles face à de vraies attaques.

## 1. Préparatifs côté Cyber

1. Activer temporairement la règle de test 100900 (décommenter dans `wazuh/rules/sentinelx_rules.xml`), redéployer (`wazuh/scripts/deploy-rules.sh`).
2. Vérifier que les règles 100100 et 100101 sont chargées également.
3. S'assurer que le volume `sentinelx-app-logs` est monté dans `wazuh.manager` et que le `localfile` est actif (`docs/wazuh-setup.md`, section 3).

## 2. Déclenchement (côté Dev)

Automatique, de bout en bout :

```bash
npm run dry-run
```

ou `bash scripts/dry-run.sh`. Variables facultatives : `TARGET` (défaut `http://localhost:3000`), `SOURCE_IP` (défaut `203.0.113.200`), `WAZUH_MANAGER` (nom du conteneur, détecté automatiquement), `ALERT_TIMEOUT` (défaut 60 s). Le script envoie un échec de connexion identifié par son `X-Request-Id`, puis suit cet identifiant de l'application jusqu'à l'alerte Wazuh. Sans conteneur Wazuh démarré, il s'arrête après la partie applicative avec un message explicite.

Manuel :

```bash
curl -s -o /dev/null -d "email=admin@supportdesk.local&password=wrong" http://localhost:3000/login
```

## 3. Les cinq questions du sujet

| # | Question | Vérification par le script | Vérification manuelle | Résultat |
|---|---|---|---|---|
| 1 | Un log émis par l'application est-il bien reçu par Wazuh ? | Ligne présente dans `app.json`, fichier lisible dans le manager, alerte portant le même `request_id` dans `alerts.json` | `docker exec supportdesk tail -n 5 /var/log/app/app.json`, puis `ossec.log` ou recherche dans le dashboard | |
| 2 | L'`event_type` attendu est-il visible dans les champs du log reçu ? | `event_type = auth_failure` dans la ligne et dans l'alerte | Dashboard, `data.event_type: auth_failure` | |
| 3 | Au moins une règle personnalisée se déclenche-t-elle sur un événement simulé ? | Identifiant de règle de l'alerte (attendu : 100100) | `rule.id: 100100` (et 100900 si activée) | |
| 4 | Une alerte apparaît-elle dans le dashboard, avec la bonne sévérité et la bonne source ? | Niveau (attendu : 7) et `source_ip = 203.0.113.200` dans l'alerte | `rule.level = 7`, `data.source_ip` = IP du client (`X-Forwarded-For` si envoyé) | |
| 5 | Un autre membre de l'équipe peut-il reproduire ce résultat ? Comment ? | Une seule commande, aucune étape manuelle côté application | Faël reproduit seul sur une pile lancée à froid (`docker compose down -v && docker compose up -d --build`), en suivant uniquement ce document | |

Contrôle dans le dashboard : Threat Hunting / Discover, filtre `data.request_id: <id affiché par le script>`, vérifier `rule.id`, `rule.level`, `data.source_ip`, `data.event_type`.

## 4. Captures et preuves

À joindre ici ou en pièces jointes versionnées (`docs/dry-run-screenshots/`, hors périmètre si non nécessaire) :
- Extrait de `app.json` contenant la ligne `auth_failure`.
- Capture du dashboard Wazuh montrant l'alerte 100100 (règle, niveau, source).
- Horodatage du test et nom de la personne ayant reproduit la procédure.

## 5. Nettoyage

1. Recommenter la règle 100900 dans `wazuh/rules/sentinelx_rules.xml` (elle alerterait sur chaque requête en continu si elle reste active).
2. Redéployer (`wazuh/scripts/deploy-rules.sh`).
3. Committer le résultat de ce document rempli.

## 6. Verdict

- [ ] Les cinq questions ont une réponse positive.
- [ ] Faël a reproduit la procédure seul, sans aide.
- [ ] La règle 100900 est désactivée après le test.

Le dry-run est validé seulement si les trois cases ci-dessus sont cochées. Dans ce cas, l'équipe passe à la phase d'attaque (Attack Plans AP-01 à AP-05).

## 7. Exécutions

| Date | Exécuté par | Application (étapes 1-3 du script) | Wazuh (étape 4) | Règle / niveau | Capture |
|---|---|---|---|---|---|
| 29/10/2026 | Faël | OK (`auth_failure`, `source_ip` 203.0.113.200, mot de passe masqué) | non lancé : Wazuh non démarré sur ce poste | — | — |
| | Rayane | | | | |
| | Faël (reproduction) | | | | |
