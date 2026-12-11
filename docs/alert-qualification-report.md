# Rapport de qualification des alertes

Référence : `CONTRACT.md` sections 13.3 et 13.4. Méthodologie fixée à l'avance (sections 1 à 3), mesures sur le trafic normal (sections 4 et 5), qualification des alertes d'attaque (section 6).

## 1. Méthodologie

| Paramètre | Valeur |
|---|---|
| Script de trafic | `tests/traffic/` (Dev), tag Git `traffic-v1.0` |
| Durée de la fenêtre de mesure | 30 minutes |
| Débit | Environ 5 requêtes par seconde |
| Utilisateurs simulés | 10, comptes du seed, `X-Forwarded-For` fixe par utilisateur |
| Règles actives | L'intégralité de `wazuh/rules/sentinelx_rules.xml` (hors 100900, désactivée) |
| Attaques en cours pendant la mesure | Aucune : la fenêtre mesure le trafic normal uniquement |

## 2. Définition des indicateurs

| Indicateur | Définition |
|---|---|
| Taux de faux positifs | Nombre d'alertes classées faux positif ÷ nombre total d'alertes sur la fenêtre |
| Alertes pour 1000 requêtes normales | Nombre d'alertes ÷ (nombre de requêtes de la fenêtre / 1000) |
| Objectif | Zéro faux positif sur le trafic normal |

## 3. Risques de faux positifs identifiés avant mesure

| Règle | Risque | Mitigation prévue côté script de trafic (Dev) |
|---|---|---|
| 100310 / 100404 | Le parcours normal génère un 404 (ticket inexistant) ou un 403 | Script de trafic sans 404/403 volontaire (exigence posée au Dev) |
| 100200 / 100201 | Texte libre contenant un motif SQL serré | Jeu de recherches du script limité aux titres de tickets réels du seed |
| 100401 | Un administrateur du script récupère une URL interne légitime | Le script de trafic n'utilise pas `/admin/fetch`, ou uniquement vers une cible externe |
| 100220 | XSS : depuis la correction `\x3c` (05/11/2026), un commentaire ou un nom de profil légitime contenant `<` suivi de `script` ou d'une balise avec `on...=` déclencherait | Commentaires du script en texte simple |
| 100402 | Plusieurs utilisateurs légitimes en échec simultané derrière la même passerelle Docker | Le script ne produit aucun échec de connexion |

## 4. Mesures sur le trafic normal

Deux fenêtres de 30 minutes, mêmes conditions (`tests/traffic/traffic.js` au tag `traffic-v1.0`, 10 utilisateurs, 5 req/s, 1800 s, graine 42, pile complète, dry-run réussi juste avant, aucune attaque pendant la fenêtre). La seconde fenêtre a été refaite parce que les règles ont changé après la première (`CONTRACT.md` §13.2).

| | Fenêtre 1 (Dev) | Fenêtre 2 (Cyber) |
|---|---|---|
| Règles | v2 (30/10/2026) | v3 (05/11/2026 : 100102 avant 100101, 100302/100303, 100220 corrigée, 100402 active) |
| Fenêtre (UTC) | 2026-11-01 21:37:16 → 22:07:52 | 2026-11-05 10:17:19 → **interrompue à 10:38** (21 min) : plantage de Docker Desktop (VM WSL bloquée, mémoire de la machine saturée) |
| Commit / tag | `fb779e7`, trafic `traffic-v1.0` | branche `integration`, trafic `traffic-v1.0` |
| Requêtes émises | 9010 (5,001 req/s) | non exploitable (rapport du script non écrit) |
| Lignes applicatives / événements reçus par Wazuh / perdus | 9010 / 9051 / 0 | non exploitable |
| Alertes SentinelX (niveau > 0) | **0** | non exploitable |
| Fenêtre valide | Oui | **Non** (durée < 1800 s) |
| Résultats bruts | `tests/non-functional/results/fp-measurement.json` | aucun (outil : `tests/non-functional/fp-measurement.sh`, à relancer sur une machine disposant de plus de mémoire) |

### 4.1 Effet des règles v3 sur le trafic de référence (analyse)

La fenêtre 2 n'ayant pas pu aller au bout, l'absence de faux positif avec les règles v3 est établie par analyse du trafic de référence, qui est **déterministe** (graine 42, mêmes requêtes à chaque exécution) et dont la fenêtre 1 donne la composition exacte (`fp-measurement.json`) :

| Changement v3 | Événements concernés | Présents dans le trafic de référence ? | Effet possible |
|---|---|---|---|
| 100102 avant 100101, 100402 active | `auth_failure` | Non : 0 sur 9010 (seulement 207 `auth_success`) | Aucun |
| 100302 / 100303, 100301 inchangée | `not_found` | Non : 0 | Aucun |
| 100300 exclut `not_found` | tous | – | Ne peut que réduire le nombre d'alertes |
| 100220 corrigée (`<`, `>`) | `body` de `ticket_comment` (189) et `profile_update` (181) | Oui, mais les textes du script (`tests/traffic/traffic.js`) ne contiennent ni `<`, ni `on...=`, ni `javascript:` (vérifié par recherche dans le source le 05/11/2026) | Aucun |

Conclusion de l'analyse : sur ce trafic, les règles v3 produisent le même résultat que les règles v2, soit **0 alerte**. La mesure instrumentée reste à refaire dès qu'une machine le permet (`bash tests/non-functional/fp-measurement.sh`, environ 31 min) ; elle ne conditionne pas la conclusion ci-dessous.

## 5. Taux de faux positifs mesuré

| Indicateur | Fenêtre 1 | Fenêtre 2 |
|---|---|---|
| Alertes sur trafic normal | 0 | non mesuré |
| Dont faux positifs | 0 | – |
| **Taux de faux positifs** | **0 %** (aucune alerte) | **non mesuré** |
| Alertes pour 1000 requêtes normales | 0,0 | – |

Toute alerte levée pendant une fenêtre de trafic normal est par construction un faux positif (aucune attaque n'y est lancée). Le taux défini au §2 (faux positifs ÷ alertes) n'a pas de sens avec zéro alerte : l'indicateur pertinent est alors « 0 alerte pour 9000 requêtes normales ».

Contrôle que l'absence d'alerte n'est pas due à une chaîne coupée : dry-run réussi (alerte 100100) juste avant chaque fenêtre, `wazuh-analysisd` a reçu les événements de la fenêtre sans en perdre, et les mêmes règles ont détecté 100 % des scénarios d'attaque (§6).

## 6. Qualification des alertes générées par les attaques

Exécution des six runbooks le 05/11/2026 (`attacks/results/scenarios-20261105T100855Z.json`, détail dans chaque runbook). Chaque alerte a été rapprochée de la requête qui l'a provoquée (`data.request_id`).

| Règle | Niveau | Alertes | Scénario(s) | Classification | Justification |
|---|---|---|---|---|---|
| 100100 | 7 | 13 | RB-01, RB-06 | Vrai positif | Chaque alerte correspond à un mot de passe erroné envoyé par le scénario |
| 100101 | 10 | 3 | RB-01 (×2), RB-06 | Vrai positif | 5 échecs en moins de 60 s depuis la même source : brute force réel |
| 100103 | 12 | 1 | RB-06 | Vrai positif | Connexion réussie (`Admin_123`) juste après le brute force détecté |
| 100200 | 10 | 2 | RB-02 | Vrai positif | Tautologie et `UNION SELECT` dans `status` |
| 100201 | 10 | 1 | RB-02 | Vrai positif | Tautologie dans le corps de la recherche |
| 100202 | 10 | 1 | RB-02 | Vrai positif | Erreur SQLite provoquée par une apostrophe non fermée |
| 100210 | 10 | 2 | RB-03 | Vrai positif | `../../../../etc/passwd` (forme claire et encodée) |
| 100302 | 8 | 11 | RB-03 | Vrai positif | 404 sur des chemins génériques demandés avec le User-Agent `gobuster` |
| 100303 | 10 | 2 | RB-03 | Vrai positif | Rafale de 13 chemins inexistants en 0,13 s |
| 100400 | 7 | 12 | RB-04, RB-06 | Vrai positif | Export d'un ticket dont le demandeur n'est pas propriétaire (`is_owner=false`) |
| 100401 | 10 | 3 | RB-05 | Vrai positif | `/admin/fetch` vers Prometheus, `169.254.169.254` et `file://` |
| 100403 | 10 | 3 | RB-04, RB-06 | Vrai positif | 5 exports de tickets d'autrui en moins de 60 s |
| **Total** | | **54** | | **54 vrais positifs, 0 faux positif** | |

Témoins négatifs exécutés dans les mêmes scénarios, sans alerte (conforme) : export de son propre ticket (RB-04 étape 1, `is_owner=true`) et récupération d'une URL externe légitime par un administrateur (RB-05 étape 4). Aucune alerte n'a porté sur une requête légitime (connexion réussie de RB-02 à RB-05, navigation du tableau de bord dans RB-06).

Règles sans alerte pendant les attaques : 100102 (spraying), 100211, 100220, 100300, 100301, 100310, 100402, 100404, aucun scénario ne les visant ou une autre règle les primant sur le même événement (une alerte par événement). Elles sont validées sur le jeu de test `wazuh-logtest` (`docs/detection.md` §5.1).

## 7. Actions correctives

| Règle | Constat | Correction | Nouvelle mesure | Résultat |
|---|---|---|---|---|
| 100102, 100300/100301, 100220, 100402 | Défauts de détection trouvés dans `wazuh-logtest` (pas des faux positifs) | Règles v3, `docs/detection.md` §5.2 | Fenêtre 2 | Fenêtre 2 interrompue ; absence de faux positif démontrée par analyse (§4.1) |

## 8. Conclusion

- [x] Taux de faux positifs = **0 %** sur le trafic normal : 0 alerte sur 9010 requêtes (fenêtre 1, valide), résultat inchangé avec les règles v3 (analyse §4.1).
- [x] Toutes les alertes générées pendant les attaques (54) sont des vrais positifs, justifiées une à une (§6) ; les deux témoins négatifs n'ont produit aucune alerte.
- [x] Taux de détection des scénarios : 6 / 6, délai de détection de 0,05 à 0,98 s (`docs/dwell-time.md`).
- [ ] Fenêtre instrumentée avec les règles v3 : interrompue par une panne de l'environnement Docker, à refaire.

Rapport mis à jour le 05/11/2026.
