# SEO Engine : cadrage des fiches Google et du suivi local

Rédigé le 26/12/2026. Source qui prévaut : la demande du propriétaire du 26/12, puis le code au commit `35c1b6c`.
Aucun nom de client ici : ce dépôt est public.

**État : accepté le 26/12. F1, F2 et F3 en ligne le jour même, F4 ferme le chantier. Reste le premier vrai post, avec
l'accord du propriétaire.**

## 1. Le projet en une page

| | |
| --- | --- |
| Objectif | Faire vivre les fiches Google sans y aller à la main, et savoir chaque semaine si l'on monte ou si l'on descend sur Google Maps |
| Pour qui | L'opérateur de la console, sur ordinateur et sur téléphone (375 px) |
| Comment | Par le Chrome du serveur, comme « Demander l'indexation » et le planificateur Google Ads. **Aucune API Google** (décision du 26/12) |
| Coût | Aucun abonnement. Quelques appels de modèle par post et par liste de mots-clés |

**Hors périmètre de la première version** : Pages Jaunes (§ 2), répondre aux avis, photos et offres dans les posts,
modification des horaires ou des informations de la fiche, quadrillage de la ville en plusieurs points, espace client.

## 2. Ce que l'essai F0 a montré (26/12, lecture seule)

| Quoi | Résultat |
| --- | --- |
| Liste des fiches | ✅ `business.google.com/locations` : 11 fiches, dont 9 validées. Chacune donne deux numéros : `n` (l'adresse de ses écrans) et `fid` |
| Avis | ✅ `google.com/local/business/<n>/customers/reviews?hl=fr` : note, nombre, texte, date approchée, répondu ou non |
| Performances | ✅ `…/promote/performance?hl=fr` : vues et interactions sur six mois, comparées par Google à la même période un an plus tôt, puis appels, itinéraires, visites du site et recherches. Rien pour une fiche pas validée |
| Posts | ✅ `…/promote/updates?hl=fr` : posts en ligne, bouton « Ajouter un post » |
| Position sur Maps | ✅ Chrome vierge, **sans compte** : 36 à 56 résultats lus dans l'ordre en 19 à 25 s. L'identifiant d'un résultat contient le `fid` : la fiche se reconnaît à coup sûr, jamais par son nom |
| Pages Jaunes | ❌ Le site répond 403 avec une vérification anti-robot. On ne la contourne pas |

## 3. Ce qui existait

Au départ : la rédaction d'un post, le choix de l'angle, l'anti-répétition, le contrôle avant envoi et un écran, qui
attendaient un accès à l'API jamais accordé. F3 en a repris les règles (`src/core/domain/gbp/posting.ts`) et retiré le
reste ; F4 a retiré le dernier appel à l'API (`lib/google/gbp.ts`, la tâche de toutes les six heures, l'autorisation
demandée au compte). Les colonnes de l'ancien chemin restent en base, vides.

## 4. Fonctionnalités

| # | Fonctionnalité | Lot |
| --- | --- | --- |
| FIC-1 | L'outil lit la liste des fiches du compte ; dans Réglages, on choisit celle du site | F1 |
| FIC-2 | Une fois par semaine : note, nombre d'avis, nouveaux avis, vues, interactions, posts en ligne. Tout est gardé, rien n'est écrasé | F1 |
| FIC-3 | Carte « Fiche Google » dans Résultats : une phrase, trois chiffres, la suite en un clic | F1 |
| POS-1 | L'outil propose les mots-clés à suivre en couvrant **chaque service** : fiche offre, pages du site, catégories de la fiche, recherches Google Ads déjà lues. Le propriétaire coche, 10 par fiche au plus | F2 |
| POS-2 | Chaque mardi à 16 h : position sur Google Maps, vue du centre de la ville de la fiche | F2 |
| POS-3 | Tableau : mot-clé, place, places gagnées ou perdues, les trois premiers. Historique en un clic | F2 |
| POST-1 | Le post écrit par l'outil se publie dans la fiche par le navigateur | F3 |
| POST-2 | Relu avant publication, ou automatique, fiche par fiche | F3 |
| POST-3 | Après l'envoi, l'outil relit la liste des posts : « En ligne » n'est dit que si Google le montre | F3 |
| ACC-1 | Accueil, « À faire » : avis de 3 étoiles ou moins sans réponse (« Ne pas répondre » l'écarte), place perdue sur Maps, post à relire ou arrêté | F4 |
| ACC-2 | Retrait de l'ancien chemin par l'API et de ses phrases (« Google n'a pas encore ouvert ses fiches à cet outil ») | F4 |

## 5. Règles

- **R1. Une fiche = un site de l'outil.** Un site a une fiche au plus. Une fiche sans site ne s'affiche que dans le choix.
- **R2. Une action à la fois**, sous le même verrou que l'indexation et Google Ads, jamais à leurs heures.
- **R3. Au premier signe de Google** (connexion demandée, vérification), tout s'arrête, comme aujourd'hui. Rien ne se
  contourne, rien ne se rejoue seul.
- **R4. Les positions se lisent sans compte**, dans un Chrome vierge jeté après usage : le classement est celui d'un
  client, et le compte du propriétaire n'est pas exposé.
- **R5. Un post ne part jamais deux fois.** Il est marqué « en cours » avant le clic ; sans réponse claire, il passe « à
  vérifier », et l'outil relit la fiche avant toute autre publication. Deux posts par semaine et par fiche au plus.
- **R6. Absent n'est pas zéro.** « Pas dans les 60 premiers » se distingue de « lecture impossible » et de « pas encore
  lu ». Une publicité ne compte pas dans le rang.
- **R7. Une semaine ne fait pas une tendance.** L'écart s'affiche toujours ; l'accueil n'alerte que pour une sortie des
  trois premiers ou cinq places perdues.
- **R8. Aucun cinquième onglet.** Les résultats vivent dans Résultats, les posts dans Pages, le choix de la fiche dans
  Réglages. Aucun mot du moteur à l'écran.
- **R9. Les avis portent des noms de personnes** : gardés sur le serveur, jamais dans un journal, effacés avec le site.

## 6. Données : une seule migration, la 049

`gbp_profiles` existe et est vide : elle gagne les deux numéros de la fiche, son état, son point sur la carte et son
réglage de publication. Quatre tables nouvelles, sans accès public : `gbp_reviews` (un avis, une ligne), `gbp_measures`
(une lecture par semaine), `local_keywords` (les mots-clés suivis), `local_rankings` (une position par mot-clé et par
semaine). Elle est écrite en entier dès F1 : **le propriétaire n'applique qu'un seul script pour tout le chantier.**

## 7. Lots

| Lot | On peut essayer | Terminé quand |
| --- | --- | --- |
| **F0** ✅ | — | Fait le 26/12 (§ 2) |
| **F1** Lire les fiches | Choisir sa fiche dans Réglages, voir note, avis et vues dans Résultats | Les lecteurs d'écran passent sur les écrans réels de l'essai ; une page inconnue rend « illisible », jamais 0 ; une lecture réelle en production |
| **F2** Positions | Cocher ses mots-clés, voir sa place et son évolution | Tests : pub ignorée, fiche absente, liste coupée, deux semaines comparées ; une mesure réelle rend la même place que l'essai à trois places près |
| **F3** Posts | Relire un post, le publier, le voir sur la fiche | Tests : double clic, réponse perdue, vérification de Google, post déjà en ligne ; un vrai post, sur une fiche choisie par le propriétaire et avec son accord |
| **F4** Accueil et ménage | Voir à l'accueil ce qui demande un geste | Un test par ligne « À faire » ; plus aucun texte ni appel de l'ancienne API |

Chaque lot : une branche, une PR, CI verte, captures à 1280 et 375 px (chargement, vide, erreur, normal), mise en
ligne contrôlée. Si le temps manque, on coupe F4, puis l'historique de F2 ; jamais R3, R5 ni R6.

## 8. Décisions

| # | Question | Décision |
| --- | --- | --- |
| 1 | API ou navigateur ? | ✅ Navigateur du serveur, aucune API Google (26/12) |
| 2 | Quelles fiches ? | ✅ Celles dont le site est déjà dans l'outil ; les autres en ajoutant leur site (26/12) |
| 3 | Qui valide un post ? | ✅ Le propriétaire relit, puis passe une fiche en automatique quand il veut (26/12) |
| 4 | Pages Jaunes ? | ✅ On s'en passe (26/12) |
| 5 | Merges ? | ✅ Chaque lot est mergé dès que la CI est verte ; le premier vrai post se demande avant (26/12) |
| 6 | Répondre aux avis ? | Plus tard : la première version les lit et signale ceux qui attendent |
| 7 | Nombre de mots-clés | 10 par fiche au plus : une vingtaine de secondes par lecture |
| 8 | Quand mesurer ? | Le mardi, rattrapé le lendemain si besoin : les fiches à 9 h, les places sur Maps à 16 h. À ces heures le Chrome du serveur est libre et les commerces sont ouverts : Maps classe aussi selon ce qui est ouvert |

## 9. Risques

| Risque | Ce qui arrive | Réponse |
| --- | --- | --- |
| Google bloque ou vérifie le compte du serveur | Indexation, Google Ads **et** fiches s'arrêtent ensemble | Peu de gestes, un à la fois, arrêt immédiat, reconnexion par la procédure existante |
| Google change un écran | Une lecture échoue | Capture gardée, écran dit « illisible » avec la dernière date connue, adresse et mots attendus au même endroit du code |
| Google refuse un post | Le post n'apparaît pas | R5 et POST-3 : l'écran le dit, rien n'est renvoyé seul |
| Le classement bouge d'un jour à l'autre | Fausse alerte | R7, même jour et même heure |
