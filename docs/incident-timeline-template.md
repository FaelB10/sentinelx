# Chronologie d'incident INC-001 (scénario RB-06)

Bonus du sujet ("Reconstruct the complete timeline of an incident from the alerts and produce a structured analysis report: timeline, IOCs, conclusion"). Basé sur le scénario enchaîné RB-06 (`attacks/runbooks/RB-06-chained.md`), qui produit naturellement une chaîne d'alertes corrélées par une `source_ip` commune.

## 1. Résumé de l'incident

| Champ | Valeur |
|---|---|
| Identifiant de l'incident | INC-001 |
| Date et fenêtre horaire | 05/11/2026, 10:08:33.577 → 10:08:41.154 UTC (7,6 s d'activité) |
| Source de l'attaque | `source_ip` : `203.0.113.16` (`X-Forwarded-For`), `remote_addr` : passerelle Docker |
| Compte compromis | `admin@supportdesk.local` (rôle `admin`) |
| Impact | Exfiltration de 10 tickets n'appartenant pas à l'attaquant (3, 5, 7, 8, 9, 11, 12, 13, 14, 15) |
| Sévérité globale | Critique (alerte 100103, niveau 12) |
| Délai de détection de la compromission | 0,05 s après la connexion réussie ; 6,4 s après la première tentative |
| Source des données | Alertes Wazuh (`wazuh-alerts-*`), filtre `data.source_ip: 203.0.113.16` ; brut : `attacks/results/scenarios-20261105T100855Z.json` |

## 2. Indicateurs de compromission (IOC)

| Type | Valeur | Source |
|---|---|---|
| Adresse IP source | `203.0.113.16` | `data.source_ip` des alertes 100100, 100101, 100103, 100400, 100403 |
| Compte ciblé puis compromis | `admin@supportdesk.local` | `data.login_identifier`, `data.user` |
| User-Agent du client | `SentinelX-RB06/1.0` | `data.user_agent` |
| Mots de passe essayés | 6 échecs (`invalid_password`), succès à la 7e tentative | `data.message` des événements `auth_failure` / `auth_success` |
| Identifiants de ressources exfiltrées | Tickets 3, 5, 7, 8, 9, 11, 12, 13, 14, 15 | `data.resource_id` des alertes 100400 / 100403 |
| Plage temporelle de l'activité | 10:08:33.577 → 10:08:41.154 UTC | `data.timestamp` |

## 3. Chronologie (dashboard Wazuh, filtre `data.source_ip: 203.0.113.16`, tri croissant)

| Horodatage du log (UTC) | Alerte (manager) | Événement | Règle | Niveau | Détail |
|---|---|---|---|---|---|
| 10:08:33.577 | 10:08:34.004 | Premier échec d'authentification | 100100 | 7 | `admin@supportdesk.local`, `invalid_password` |
| 10:08:34.649 → 10:08:36.778 | | Échecs 2 à 4 | 100100 | 7 | Une tentative par seconde |
| 10:08:37.836 | 10:08:38.009 | Brute force détecté | 100101 | 10 | 5 échecs en 4,3 s depuis la même source |
| 10:08:38.891 | 10:08:38.974 | 6e échec | 100100 | 7 | |
| 10:08:39.961 | 10:08:40.009 | Connexion réussie, compte compromis | 100103 | 12 | Succès après brute force, même source, 0,05 s de délai |
| 10:08:41.037 | – | Accès au tableau de bord | – | – | `dashboard_view`, aucune alerte (navigation normale) |
| 10:08:41.053 | 10:08:42.010 | Premier export d'un ticket d'autrui | 100400 | 7 | Ticket 3 |
| 10:08:41.059 → 10:08:41.091 | 10:08:42.010 | Exports suivants | 100400 | 7 | Tickets 5, 7, 8 |
| 10:08:41.097 | 10:08:42.010 | Exfiltration en rafale détectée | 100403 | 10 | 5e export d'autrui en 0,04 s (ticket 9) |
| 10:08:41.101 → 10:08:41.154 | 10:08:42.010 | Poursuite de l'exfiltration | 100400 / 100403 | 7 / 10 | Tickets 11, 12, 13, 14 (100403), 15 |

## 4. Analyse

- **Vecteur d'entrée** : force brute sur un compte administrateur, sans limitation du nombre de tentatives côté application.
- **Progression** : la session compromise a immédiatement servi à accéder à des ressources hors périmètre légitime (export de tickets d'autres utilisateurs), sans action supplémentaire de contournement.
- **Détection** : la chaîne complète a été détectée par cinq règles successives (100100, 100101, 100103, 100400, 100403), de la tentative initiale à l'exfiltration confirmée, chaque étape en moins d'une seconde. Dwell time de la chaîne : 8,4 s (`docs/dwell-time.md`).
- **Rapidité de l'attaquant** : 10 tickets exportés en 0,1 s. La détection est quasi immédiate, mais aucune réponse automatique n'existe : sans action humaine (ou *active response* Wazuh), l'exfiltration est terminée avant que l'alerte ne soit lue.
- **Angle mort identifié** : si l'attaquant avait fait tourner son adresse IP (`X-Forwarded-For`) pendant la phase 1, seule la règle 100402 (rotation d'IP) aurait pu la détecter ; sans elle, les règles 100101/100102 auraient pu être contournées (voir `docs/security-tests.md`, section 3).

## 5. Conclusion et recommandations

- [x] Les alertes partagent la même `source_ip` (`203.0.113.16`) : la chaîne se reconstitue par un seul filtre dans le dashboard.
- Recommandation applicative (hors périmètre de ce projet, à titre d'exemple) : limiter le nombre de tentatives de connexion par compte, indépendamment de la détection.
- Recommandation de détection : 100402 est active depuis le 05/11/2026 en complément de 100101/100102 pour couvrir la rotation d'IP.
- Recommandation de réponse : déclencher une *active response* Wazuh sur 100103 (blocage de la source, invalidation de la session) pour couper la phase d'exfiltration.

## 6. Reproduire ce document

1. Exécuter `attacks/runbooks/RB-06-chained.md` (ou `python attacks/run-scenarios.py RB-06`).
2. Dans le dashboard Wazuh, filtrer `rule.groups: sentinelx AND data.source_ip: <IP relevée>`, trier par horodatage croissant.
3. Reporter chaque alerte dans le tableau de la section 3.
4. Compléter les sections 1, 2 et 5 à partir des résultats obtenus.
