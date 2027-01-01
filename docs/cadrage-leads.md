# SEO Engine — cadrage : démarchage automatique des entreprises qui se créent (leads)

Chantier demandé par CNX Solutions le 11/12/2026. Ce document est à valider avant la première ligne de code.

**Sources, dans l'ordre où elles prévalent**

1. **La demande de CNX** (11/12/2026) : repérer, dès leur création, les nouvelles entreprises et les nouveaux noms de
   domaine, puis leur proposer par e-mail un site et un référencement portés par le moteur. Le démarchage est un
   **module du moteur**, dans le même code, le même conteneur et le même déploiement, servi sur leads.cnx-solutions.fr.
   Les réponses du 11/12 sont au § 7 (décisions 1 à 4).
2. **Les recherches du 11/12/2026** : sources ouvertes, cadre légal, délivrabilité. Les liens sont en fin de document.
3. **Le code du moteur**, pour tout ce qu'on réutilise : `main` à `a1184c8`, relevé le 11/12/2026.

Les lots portent le préfixe **P** (prospection), pour ne pas se confondre avec les lots L du
[cadrage du moteur](cadrage.md).

---

## 1. Le projet en une page

| Élément | Valeur |
|---|---|
| Objectif | Chaque jour, trouver les entreprises qui viennent de naître, savoir si elles ont un site et ce qu'il vaut, et leur écrire au bon moment avec un mini-audit de leur propre site |
| Où | **Dans le moteur** : même code, même conteneur, même base, même déploiement. Une seconde adresse, leads.cnx-solutions.fr, mène au même conteneur |
| Public | L'opérateur CNX seul, derrière la barrière existante. Seules les pages de mini-audit et de désinscription sont publiques |
| Référence figée | `main` à `a1184c8`, 11/12/2026 |
| Cibles | Back-office : ordinateur d'abord, utilisable sur mobile, comme la console du moteur · Page d'audit : **mobile d'abord** (375 px), affichée en moins de 2 s, car le prospect l'ouvre depuis l'e-mail, sur son téléphone |
| Zone | Toute la France (décision 6) |
| Sources V1 | Créations d'entreprises (Sirene, RNE) croisées avec les .fr enregistrés chaque jour (AFNIC) |
| Données | Données publiques d'entreprises (Sirene, RNE, AFNIC) + l'adresse e-mail publiée par l'entreprise sur son site. Aucune donnée de dirigeant stockée |
| Canal V1 | E-mail, à une adresse publiée par l'entreprise sur son propre site. Le courrier vient en P7 |
| Envoi | Validation humaine de chaque e-mail au départ, puis envoi automatique segment par segment |
| Expéditeur | **contact@cnx-solutions.fr, par Brevo** (décision 8, risque accepté au § 8) |
| Échéance | Aucune date : les lots s'enchaînent, premiers e-mails réels à la fin de P5 (décision 13) |

**Avant / cible**

| | Aujourd'hui | Cible |
|---|---|---|
| Trouver un prospect | À la main, au hasard | Chaque matin, les créations de la veille, filtrées par activité et par zone |
| Savoir s'il a besoin de nous | Inconnu | Classé : pas de site · page parking · site en construction · site faible · site correct |
| Le contacter | E-mail générique | Mini-audit de **son** site, envoyé 3 à 30 jours après sa création |
| Suivre | Rien | Contacté → audit consulté → réponse → client, par source et par activité |
| Le signer | Création du site à la main | Un prospect gagné devient un site du moteur, sans ressaisie |

**Hors périmètre, et pourquoi**

| Exclu | Raison |
|---|---|
| Fichiers de zone .com, .net… (ICANN) | Leurs conditions d'accès interdisent la prospection par e-mail, téléphone ou fax ; l'accès est révoqué en cas d'abus |
| WHOIS | Coordonnées des titulaires masquées depuis le RGPD |
| Google Maps, fiches Google | Stockage interdit en dehors de l'identifiant : pas de base de prospects possible |
| LinkedIn | Aspiration sanctionnée (Kaspr, 240 000 €, 2024) |
| Téléphone, SMS | Un micro-entrepreneur est à la frontière du régime « particulier » (accord préalable depuis le 11/08/2026) |
| Pixel d'ouverture | Accord préalable exigé par la CNIL depuis le 14/04/2026. On mesure les réponses et les audits consultés |
| Flux complet des certificats SSL | Énorme volume pour peu de prospects. L'interroger par nom (crt.sh) était prévu en P2 ; abandonné, voir SRC-5 |
| Adresses devinées (contact@…) | Taux de rebond élevé et aucune base légale solide |
| Lecture automatique des réponses | L'opérateur les marque d'un clic en V1 (MAIL-8) |

**Ce qu'on ne construit donc pas** : aucune écoute du flux des certificats, aucun module téléphone ou SMS, aucune IA
dans les e-mails, aucune lecture de boîte mail, aucune synchronisation avec un CRM.

---

## 2. Inventaire des fonctionnalités

Les identifiants nomment les branches et les PR (`feat/P1-SRC-1-sirene`). État dans le moteur à `a1184c8` :
✅ existe · 🟡 une base existe, à étendre · ❌ à construire.

### SRC — Collecte

| Id | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| SRC-1 | Créations de la veille depuis l'API Sirene : nom, adresse, activité (NAF), forme juridique, date | API Sirene (INSEE) | ✅ P1 : chaque jour à 11 h, les sièges des entreprises **traitées** la veille par l'Insee et créées dans les 30 derniers jours (une création s'enregistre souvent des jours plus tard) ; rattrapage d'une semaine ; table `lead_companies`, journal `lead_collections` (migration 033) | P1 |
| SRC-2 | Filtres d'entrée : activité, forme juridique, statut de diffusion (§ 3, R1 à R3) | Règles § 3 | ✅ P1 : `src/core/domain/leads/intake.ts`, chaque exclusion comptée par motif ; les sociétés civiles **professionnelles** (avocats, médecins, architectes…) sont gardées ; holdings et secteur public reconnus en NAF rév. 2 comme en NAF 2025 (en vigueur en janvier 2027). Recette sur la journée réelle du 16/12/2026 : 4 660 sièges lus, 1 153 gardés (décision 15) | P1 |
| SRC-3 | Complément depuis le RNE : description d'activité. **Aucune donnée de dirigeant stockée** (collecte minimale) | API RNE (INPI) | ❌ reporté hors de P1 (écart assumé) : sans compte INPI, aucune réponse réelle sur laquelle tester l'adaptateur ; il le sera dès le compte ouvert | P1 |
| SRC-4 | Liste quotidienne des .fr enregistrés la veille | AFNIC open data | ✅ P2 : `src/adapters/leads/afnic.ts`, `AAAAMMJJ_CREA_fr.txt`, un nom par ligne, gardé 7 jours par l'AFNIC ; chaque nom vérifié dans le DNS. Réutilisation commerciale permise si la source est citée : l'écran nomme l'AFNIC. Recette du 16/12/2026 : 4 481 noms, 91 % avec une adresse web | P2 |
| SRC-5 | Domaines candidats d'une entreprise : nom → `nom.fr`, `nom-ville.fr`, `nom.com`…, vérifiés par DNS et par les certificats (crt.sh) | Calcul + DNS + crt.sh | ✅ P2 par le DNS (`src/core/domain/leads/domains.ts`, six candidats au plus). **crt.sh abandonné** (écart assumé) : le 18/12/2026, il rendait 0 certificat pour des domaines qui en ont, et 502 sur toute recherche par nom. Recette du 16/12 : 1 153 entreprises, 6 019 candidats, 542 entreprises avec au moins un domaine — dont beaucoup appartiennent à d'autres (noms courants, .com) : c'est P3 qui prouve (R5) | P2 |

### QUAL — Rapprochement et qualification

| Id | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| QUAL-1 | Rapprocher une entreprise d'un domaine : SIREN trouvé dans les mentions légales (preuve), sinon nom + adresse du siège (indice) | R5 | ✅ P3 (`src/core/domain/leads/qualification.ts`). Preuve : le SIREN (ou le numéro de TVA qui le contient) annoncé comme tel sur l'accueil ou les pages mentions légales, contact, à propos, clé de contrôle vérifiée. Indice : le nom de l'entreprise **et l'adresse de son siège** (voie, numéro, puis code postal ou ville) sur le site, ou un .fr enregistré à moins de 30 jours de la création. **P8b** : le nom et la ville seuls ne suffisent plus (046) ; ils désignaient surtout des marques et des sociétés plus anciennes du même nom. Un site qui déclare le SIREN d'une **autre** entreprise n'est pas le sien. Un domaine prouvé devient celui de l'entreprise, même trouvé par la liste AFNIC | P3 |
| QUAL-2 | Classer le site : aucun · parking · en construction · faible · correct | Crawler durci (R12) | ✅ P3 (`src/core/domain/leads/site.ts`, lecture par `src/adapters/leads/site-reader.ts`, chaque nuit à 1 h 30, toujours par la garde). Classe inconnue quand robots.txt ou une vérification anti-robot cache le site. Faible : moins de 300 mots, moins de 3 pages internes, sans viewport, sans https ou sans titre. Pages des hébergeurs et des places de marché reconnues par leur titre, quel que soit leur texte caché. **Corrigé le 30/12** : une adresse de plus de 2 048 caractères se garde sans ses paramètres, et une lecture que la base refuse ne bloque plus celles d'après | P3 |
| QUAL-3 | Trouver l'adresse e-mail publiée sur le site (contact, mentions légales), sur le même domaine | R4 | ✅ P3 : une adresse au nom du site ou d'un de ses sous-domaines (jamais d'un domaine parent), une boîte générique de préférence, gardée avec sa page ; écritures masquées (`&#64;`, `%40`) décodées. Collecte minimale : l'adresse d'un domaine AFNIC qui ne déclare aucun SIREN n'est pas gardée. Une adresse sur la liste d'opposition est retirée du prospect | P3 |
| QUAL-4 | Score du prospect : besoin (classe du site) × priorité de l'activité (BTP et rénovation en tête, R2b) × fraîcheur | R2b, R6 | ✅ P3 : score = 100 × besoin (aucun et parking 1, en construction 0,9, faible 0,7, correct 0,3, inconnu 0,5) × activité (1 pour les activités prioritaires de Paramètres, 0,6 sinon). **Écart assumé** : la fraîcheur n'entre pas dans le score, qui vieillirait chaque jour en base ; le prospect garde sa fenêtre de contact (R6), sur laquelle la file de P5 filtre. **Corrigé en P5** : l'écran Paramètres perdait en silence la liste des activités prioritaires à l'enregistrement (le schéma ne la connaissait pas) ; elle est désormais gardée, et une activité mal écrite est refusée à la saisie | P3 |
| QUAL-5 | Revoir à J+30 et J+60 les entreprises sans site, qui ont pu en ouvrir un depuis | — | ✅ P3c (`lib/leads/review.ts`, dans le passage de 11 h). Sans site = aucun domaine retenu, ou un site aucun, parking, en construction. Leurs domaines sont cherchés de nouveau dans le DNS, leurs sites vides relus la nuit, l'entreprise requalifiée. Au moins 14 jours après le regard précédent. La règle vit dans `lead_reviews_due` (036). Recette (19/12, lecture seule) : **6,3 % d'adresses** pour les entreprises traitées le 18/11 (~J+30), 6,0 % pour celles du 19/10 (~J+60), contre 0,5 % à J+1 | P3 |

### AUD — Mini-audit

| Id | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| AUD-1 | Analyse du site du prospect : pages, titres, indexation, vitesse | `lib/analyzer/crawler.ts` | ✅ P4. `crawler.ts` passe désormais par la garde (`guardedFetch`) pour ses trois requêtes : concurrents d'une SERP, sites clients et prospects. L'audit lit l'accueil et le plan du site du prospect (`auditSite`, `src/adapters/leads/site-reader.ts`) : même robot CNXBot, robots.txt respecté, mesuré sur la règle du crawler (`parsePage`). Douze constats (`src/core/domain/leads/audit.ts`) : https, mobile, indexation, titre, description, titre principal, texte, nombre de pages, plan du site, ville, coordonnées lisibles, temps de réponse. Rapport **figé** en base la nuit qui suit la qualification (`lib/leads/audits.ts`), 500 par nuit au plus, huit sites à la fois. **Règles réécrites en P8** après la première nuit réelle (23/12) : seuls restent les constats que le prospect peut vérifier et qui lui coûtent des clients (indexation, https, mobile, titre réduit au nom, moins de 150 mots, une ou deux pages, téléphone non cliquable, présentation absente, plus de 3 s) ; un site pas encore ouvert n'est pas audité. Rejoué sur les 205 sites de la nuit : 62 avec au moins un constat, 128 sains, 15 pas ouverts ou injoignables | P3–P4 |
| AUD-2 | Trois sujets de pages qu'on écrirait pour lui, tirés de son activité et de sa ville | Gabarits par activité, sans IA (décision 11) | ❌ Livré en P4, **retiré en P8** : le code NAF dit mal le métier réel, et près d'un audit sur deux recevait le jeu passe-partout | P4 |
| AUD-3 | Page publique `leads.cnx-solutions.fr/a/<jeton>` : l'audit, sans connexion, avec un jeton impossible à deviner | Modèle de `/espace/desinscription/[jeton]` | ✅ P4 : jeton de 256 bits (`lead_audits`, 037), 404 pour un jeton inconnu, de mauvaise forme ou d'un prospect désinscrit ; CSP à nonce tiré par requête, sans référent ni indexation, 30 pages par minute et par IP ; aucun script à nous. Sa première ouverture est datée (P6). Recette (20/12, build de production, base factice en local) : **0 violation de CSP** sur les quatre pages, rien ne déborde à 375 px, premier affichage en 120 ms | P4 |

### MAIL — E-mail et envoi

| Id | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| MAIL-1 | E-mail à partir d'un gabarit fixe, rempli avec les constats de l'audit | `lib/email/templates.ts`, `layout.ts` | ✅ P4 (`lib/leads/email.ts`) : les trois pires constats, le bouton vers l'audit, les trois pages, « répondez à cet e-mail » (décision 12), aucune image. **Écart assumé** à la recommandation de la décision 10 : le gabarit vit dans le code, où un test garantit ses mentions ; il ne cible personne. **P8** : e-mail court (les constats en une ligne chacun, un lien, une phrase sur CNX), rien sur la façon de prospecter ; l'explication est sur la page d'audit. **P9c** : l'écart avec le premier concurrent, en chiffres, à la place des défauts du site (§ P9) | P4 |
| MAIL-2 | Mentions obligatoires : origine de la donnée, finalité, droit d'opposition, lien vers la politique de confidentialité | RGPD art. 14 | ✅ P4 : le gabarit refuse de se rendre sans les trois blocs ni avec un lien qui n'en est pas un. La politique des prospects est publiée sur `leads.cnx-solutions.fr/confidentialite`. **P8** : l'e-mail dit qui écrit, à qui et pourquoi ; l'origine de la donnée est sur la politique liée (`docs/leads-rgpd.md` § 3) | P4 |
| MAIL-3 | Désinscription en un clic (en-tête de désinscription + page), effective immédiatement et pour toujours | Désinscription de l'espace client (migration 027) | ✅ P4 : `List-Unsubscribe` et `List-Unsubscribe-Post` (RFC 8058), page qui ne change rien à l'ouverture, envoi en un clic. L'empreinte de l'adresse et le SIREN vont sur la liste d'opposition, l'adresse est effacée du prospect sur-le-champ (`leads.opposed_at`, 037). Aucun retour possible | P4 |
| MAIL-4 | File de validation : chaque e-mail prêt s'affiche avec l'audit, à valider, corriger ou écarter en un clic | — | ✅ P5 (`/leads/envois`, `lib/leads/messages.ts`) : la nuit, `lead_prepare_messages` (038) prépare le premier e-mail de chaque prospect audité et joignable. Chaque ligne montre l'entreprise, son site, la preuve ou l'indice (R5), l'adresse et sa page, les constats et l'e-mail tel qu'il partira. « Corriger » change le nom de l'entreprise et l'objet, puis valide. La validation fige le rendu et ses en-têtes ; un e-mail prêt dont la fenêtre passe expire | P5 |
| MAIL-5 | Envoi depuis contact@cnx-solutions.fr par Brevo, avec un plafond par jour qui monte progressivement (R10) | `lib/email/mailer.ts`, groupes de `/parametres` (L8) | ✅ P5 (`lib/leads/send.ts`) : groupe « Envoi de la prospection » de `/parametres` (SMTP, expéditeur, secret du webhook), destination à part. Plafond : 20 par jour les sept premiers jours, 30 à J+7, 40 à J+14, 50 dès J+21, comptés depuis le premier envoi. Jours ouvrés, 9 h à 18 h : ni le week-end, ni les onze jours fériés légaux (`src/core/domain/leads/holidays.ts`, ajouté le 22/12 : le 25/12 et le 1/1 tombaient un vendredi) ; un passage toutes les 10 min qui envoie une part du reste du jour. R1 relu juste avant chaque envoi. Un message ne part qu'une fois : resté plus de 15 min en cours d'envoi, il passe en échec et n'est jamais renvoyé. En-têtes Brevo `X-Mailin-custom` (l'identifiant du message, pour rapprocher les événements) et `X-Mailin-Tag` | P5 |
| MAIL-6 | Pause automatique si les rebonds ou les plaintes dépassent un seuil, plus un interrupteur manuel | R10 | ✅ P5 (`lib/leads/brevo-events.ts`, `/api/leads/brevo`) : Brevo signale rebonds, plaintes et désinscriptions au webhook, fermé par son propre secret. Un rebond met l'adresse sur la liste d'opposition ; une plainte vaut opposition. Au-delà de 3 % de rebonds ou de 0,1 % de plaintes des envois des 30 derniers jours, la pause s'ouvre seule (`lead_sending_pauses`) ; seul un geste dans la console la lève. Le bouton « Mettre en pause » coupe sur-le-champ. **Lu à la lettre** : une seule plainte sur moins de mille envois dépasse 0,1 % et met en pause | P5 |
| MAIL-7 | Une relance au plus, puis plus jamais sans réponse | R7 | ✅ P5 : la relance est préparée à J+6 d'un premier e-mail sans suite (ni réponse, ni rebond, ni plainte), et validée à la main comme le premier. Une seule par prospect (`lead_messages_once`, unique par prospect et par étape) ; une suite arrivée entre-temps l'expire et l'empêche de partir | P5 |
| MAIL-8 | Les réponses arrivent dans la boîte contact@ ; l'opérateur marque « a répondu » d'un clic. La lecture automatique de la boîte viendra après la V1 | — | ✅ P5 : onglet « Envoyés » de `/leads/envois`, bouton « A répondu », qui expire la relance | P5 |

### SUIV — Suivi

| Id | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| SUIV-1 | Statut du prospect : repéré · qualifié · prêt · envoyé · audit consulté · a répondu · client · refus · opposé | R7 | ✅ P6 : `lead_company_facts` (039), une ligne par entreprise collectée, son statut le plus avancé l'emportant ; écran `/leads/suivi`, sur 30, 90 ou 365 jours. **Écart** : « client » et « refus » sont des suites de l'e-mail envoyé (`lead_messages.outcome`), posées d'un clic dans l'onglet « Envoyés » comme « A répondu » ; comme elle, elles arrêtent la relance (R7) | P6 |
| SUIV-2 | Taux par source, activité et région : e-mail trouvé, audit consulté, réponse, client, plainte | — | ✅ P6 : `lead_rates` (039), comptés en base, par activité, région ou source du site (liste AFNIC, nom de l'entreprise, aucune) ; rebonds en plus. L'activité est regroupée par division NAF (16 groupes, les mêmes métiers en NAF rév. 2 et 2025), la région est la région Insee du département ; les deux regroupements vivent en SQL seulement (`lead_activity_group`, `lead_region`) | P6 |
| SUIV-3 | Envoi automatique d'un segment (activité × région) dont les chiffres sont bons, avec possibilité de le couper | Décision 3 | ✅ P6 : `lead_auto_segments` (039). Un segment peut passer en automatique s'il a reçu au moins 20 e-mails en 90 jours, sans plainte, avec 3 % de rebonds au plus ; chaque passe d'envoi valide alors ses e-mails prêts, **seulement ceux des prospects prouvés par leur SIREN** (R5), toujours sous les plafonds, la pause et l'interrupteur de P5. Une plainte, ou des rebonds au-delà de 3 %, le repassent en manuel dès l'événement de Brevo (ou à la passe suivante). Chaque message garde qui l'a validé (`validated_by`). **Écart** : une seule plainte coupe le segment, là où la pause générale attend 0,1 % | P6 |
| SUIV-4 | « Devenu client » : crée le site dans le moteur avec l'URL, l'activité et la ville déjà connues | Création de site existante (`app/api/sites`) | ✅ P6 : le bouton pose la suite, puis ouvre `/sites/new` avec le nom et l'adresse du site (https seulement), la ville et l'activité rappelées dans un bandeau ; une fois le site enregistré, la stratégie s'ouvre avec le nom et la ville. **Écarts** : le site n'est pas créé d'office, il lui faut une méthode de publication et des identifiants que seul le client donne ; l'activité reste un code NAF, faute de libellés en base | P6 |

### RGPD — Conformité

| Id | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| RGPD-1 | Liste d'opposition globale, consultée avant toute collecte et tout envoi. On n'y garde que l'empreinte de l'adresse | RGPD art. 21 | ❌ | P0 |
| RGPD-2 | Registre du traitement, analyse d'intérêt légitime, politique de confidentialité des prospects | RGPD art. 6, 14, 30 | ❌ | P0 |
| RGPD-3 | Suppression automatique : 3 ans après le dernier contact sans réponse, immédiate en cas d'opposition | R11 | ✅ P6 : `lead_purge` (039), chaque nuit à 1 h 30, interrupteur coupé ou non : efface les entreprises collectées il y a plus de trois ans dont aucun contact n'a moins de trois ans (e-mail préparé ou envoyé, suite, consultation de l'audit, désinscription), avec prospects, audits et messages, 5 000 par nuit au plus. **Les clients restent.** L'opposition efface l'adresse sur-le-champ (P4) ; la liste d'opposition ne se purge jamais | P6 |

### POST — Courrier (après la V1)

| Id | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| POST-1 | Lettre automatique pour les entreprises sans site ni e-mail, à l'adresse Sirene, via l'API La Poste (à partir de 1,60 € la lettre) | API Lettre (La Poste) | ❌ | P7 |

---

## 3. Règles métier

| # | Règle | Source | Garantie |
|---|---|---|---|
| R1 | **Exclusions absolues** : fiche Sirene en « diffusion partielle » (opposition à la prospection), adresse ou entreprise sur la liste d'opposition, entreprise déjà cliente (son domaine est dans `sites`) | Code de commerce R.123-224 ; RGPD art. 21 | Domaine pur testé, appelé à l'entrée **et** juste avant l'envoi |
| R2 | **Toutes activités, sauf celles qui n'ont pas l'usage d'un site** : SCI et sociétés civiles (sauf professionnelles), holdings (NAF 64.2) et sièges sociaux (70.10), location immobilière (68.20) et indivisions, associations (sauf d'avocats), sociétés étrangères non immatriculées en France (3220), administrations | Décision 7 ; régime B2B : l'offre doit concerner l'activité | Liste noire de formes juridiques et de codes NAF, testée |
| R2b | **Priorité au BTP et à la rénovation** : division NAF F (41, 42, 43 : gros œuvre, second œuvre, plomberie, électricité, peinture, menuiserie, couverture…), plus architectes (71.11Z) et paysagistes (81.30Z). Le score les place en tête de la file de validation, et les plafonds d'envoi du jour les servent en premier | Décision 7 | Poids d'activité dans le score (QUAL-4), testé ; liste réglable dans `/parametres` |
| R3 | **Micro-entrepreneurs exclus en V1** : ce sont des personnes physiques, avec un risque RGPD plus élevé et un budget plus faible | Recommandation, décision 5 | Filtre sur la catégorie juridique |
| R4 | **Seulement une adresse publiée par l'entreprise elle-même**, sur son domaine. Jamais d'adresse devinée | CNIL, régime B2B | Le prospect garde la page où l'adresse a été trouvée |
| R5 | **Rapprochement prouvé** : un SIREN lu dans les mentions légales vaut preuve. Nom + adresse du siège ne vaut qu'indice, et l'opérateur doit valider ; nom + ville ne vaut rien (P8b) | Éviter d'écrire à la mauvaise entreprise | Domaine pur, avec un niveau de confiance porté par le prospect |
| R6 | **Fenêtre de contact** : de J+3 à J+30 après la création (ou après l'apparition du domaine) | Moment où l'entreprise cherche ses prestataires | Calculée, testée. Apparition : le jour où l'AFNIC liste le domaine, ou celui de la revue (QUAL-5) qui trouve un site à une entreprise qui n'en avait pas : sans cela, une adresse trouvée à J+30 serait déjà hors fenêtre |
| R7 | **Un contact et une relance au plus** ; une réponse arrête la séquence ; une opposition vaut pour toujours | CNIL | Machine à états testée |
| R8 | **Premier e-mail** : finalité, lien vers l'origine de la donnée et les droits, lien d'opposition | RGPD art. 14 | Le gabarit refuse de se rendre sans ces trois éléments |
| R9 | **Aucun pixel de suivi** | CNIL, recommandation du 14/04/2026 | Pas d'image distante dans le gabarit, vérifié par un test |
| R10 | **Plafonds d'envoi** : 20 e-mails par jour la première semaine, puis paliers jusqu'à 50. Pause si rebonds > 3 % ou plaintes > 0,1 % | Exigences de Gmail, Yahoo et Microsoft ; compte Brevo à protéger (§ 8) | Compteurs en base, pause automatique |
| R11 | **Conservation** : 3 ans au plus après le dernier contact sans réponse | CNIL, prospects | Tâche planifiée de purge |
| R12 | **Le crawler ne sort que vers Internet.** Un domaine peut pointer vers le serveur lui-même ou vers le réseau interne (l'indexer, l'autre application du VPS, les métadonnées de l'hébergeur), et ce qu'il lit finirait sur une page d'audit **publique**. On résout le DNS avant chaque requête, on refuse les adresses privées, de bouclage, locales ou réservées (IPv4 et IPv6) et tout port autre que 80 et 443, on suit les redirections une à une en revérifiant chaque saut, et on plafonne la taille et la durée de chaque réponse | `dev-securite` ; aujourd'hui `crawler.ts` suit les redirections sans filtre (`redirect: 'follow'`) | Garde testée sur chaque cas (127.0.0.1, 10/8, 172.16/12, 192.168/16, 169.254/16, ::1, fc00::/7, redirection vers une IP interne), posée en P3 **avant** le premier crawl d'un domaine inconnu |
| R13 | **Tout texte lu sur un site tiers est hostile** (titres, nom, adresse) : échappé dans l'e-mail et dans la page d'audit | `dev-securite` | Test qui injecte `<script>` et `<a href>` dans chaque champ du gabarit et de la page |
| R14 | **Aucune adresse e-mail de prospect dans les journaux** : l'identifiant du prospect seulement | `dev-securite` | Revue des journaux de chaque lot |

---

## 4. Architecture

### 4.1 Un module du moteur, pas une application à part

Le démarchage vit dans le dépôt du moteur et part dans **la même image Docker**, par le même flux (branche → PR → CI
verte → squash merge → déploiement). Il n'y a ni second conteneur, ni seconde base, ni second déploiement.

- **Les deux adresses mènent au même conteneur.** nginx reçoit un **nouveau** vhost `leads.cnx-solutions.fr`, qui
  renvoie vers le même port que `seo.cnx-solutions.fr`. Aucun vhost existant n'est modifié, et on lance `nginx -t`
  avant de recharger. Le certificat se pose comme pour seo.cnx-solutions.fr au bootstrap :
  `certbot --nginx -d leads.cnx-solutions.fr`, qui n'édite que le vhost de ce nom (`docs/deploiement.md` § 9).
- **`proxy.ts` aiguille selon l'adresse.** Sur leads.cnx-solutions.fr, `/` mène au back-office du démarchage
  (`/leads`). La barrière reste la même (`APP_ACCESS_SECRET`). Trois exceptions publiques, **sur ce nom seulement**,
  sur le modèle de l'espace client (`isClientSpacePath`) : `/a/<jeton>` (l'audit), `/desinscription/<jeton>` et
  `/api/leads/desinscription/<jeton>`, où poste la désinscription en un clic (RFC 8058). `lib/leads/gate.ts`. En P4,
  une quatrième, sans jeton : `/confidentialite`, la politique des prospects que le premier e-mail cite. En P5, une
  cinquième : `/api/leads/brevo`, le webhook de Brevo, fermé par son propre secret et limité à 120 appels par minute
  et par IP.
- **La règle de l'instance unique s'applique telle quelle.** Les tâches de collecte et d'envoi s'ajoutent au
  planificateur existant (`lib/scheduler/cron.ts`). Il n'y a rien de plus à garantir : un seul process, un seul
  envoi.

### 4.2 Ce qu'on réutilise, ce qu'on ajoute

| Élément | Origine |
|---|---|
| Crawler et analyse de page | **Réutilisés** tels quels : `lib/analyzer/crawler.ts` |
| Barrière, aiguillage des pages publiques | `proxy.ts`, étendu par l'adresse et les trois exceptions publiques |
| Planificateur | `lib/scheduler/cron.ts` : collecte la nuit, envoi en heures ouvrées |
| File d'envoi et désinscription | Même modèle que `email_outbox` (migration 027) : file en base, envoi par une tâche du planificateur, lien de désinscription par jeton. **Mais une file à part** (`lead_messages`) |
| Serveur d'envoi | `lib/email/mailer.ts` (nodemailer) avec **un second réglage SMTP** : le relais SMTP de Brevo, expéditeur contact@cnx-solutions.fr, avec une clé SMTP Brevo propre au démarchage. Les e-mails aux clients gardent leur réglage, intouché. Passer plus tard à un autre expéditeur ne demandera qu'un changement de réglage |
| Réglages (zones, activités, plafonds, interrupteur) | En base, dans l'écran `/parametres` (L8). Pas dans le code : le dépôt est public |
| Clés (API Sirene, RNE, SMTP Brevo du démarchage) | Un nouveau groupe de `/parametres`, chiffré dans `app_settings`, lu par `lib/settings/values.ts`. Le SMTP du démarchage est une destination à part (`destination: true`) : un secret saisi pour lui ne part jamais vers le SMTP des clients |
| Exclusion des clients | Directe : même base, lecture de `sites` |
| « Devenu client » | Ouvre la création d'un site, pré-remplie (SUIV-4) |
| Adaptateurs Sirene, RNE, AFNIC, DNS, crt.sh | **Nouveaux**, chacun isolé derrière une interface et testé sur des réponses enregistrées |

### 4.3 Où va le code (les conventions du moteur)

```
src/core/domain/leads/            règles pures : exclusions, pertinence, rapprochement, fenêtre, séquence, plafonds
src/adapters/…/leads/             Sirene, RNE, AFNIC, DNS, crt.sh
lib/leads/                        orchestration : collecte du jour, qualification, préparation, envoi
app/(dashboard)/leads/            back-office : file de validation, prospects, chiffres
app/a/[token]/, app/desinscription/[token]/   pages publiques
app/api/leads/                    routes du back-office
```

### 4.4 Données : de nouvelles tables dans la base du moteur (migrations 031 et suivantes)

Chaque lot crée ses tables dans sa propre migration, appliquée juste avant le merge de sa PR : on ne fige pas en P0
les colonnes de P5. P0 crée `lead_suppressions` (031).

| Table | Contenu |
|---|---|
| `lead_companies` | SIREN, nom, NAF et sa nomenclature, forme juridique, adresse, date de création, source. Seules les fiches diffusibles y entrent (R1) : le statut de diffusion n'y est donc pas gardé (033). Le jour de sa dernière revue à J+30 ou J+60 (036) |
| `lead_collections` | Une ligne par journée lue : lues, gardées, écartées par motif, état, erreur (033) |
| `lead_domains` | Nom de domaine, liste AFNIC où il est apparu, entreprise dont le nom l'a fait essayer, résultat DNS. Un candidat inexistant n'est pas gardé ; un domaine AFNIC qu'aucune entreprise n'a réclamé est effacé après 60 jours (034). `lead_collections` reçoit une source (Sirene, AFNIC), `lead_companies` la date où ses domaines ont été cherchés (034) |
| `leads` | Une ligne par entreprise : domaine retenu (ou aucun), niveau de rapprochement (preuve ou indice), classe du site, adresse e-mail et page où elle a été trouvée, score, fenêtre de contact (035). `lead_domains` reçoit ce que la lecture du site a trouvé — classe, SIREN déclarés, adresse e-mail et sa page, nom et adresse du siège vus ou non (046) —, `lead_companies` la date de sa qualification (035). Le statut de l'envoi vit dans `lead_messages` (038) |
| `lead_audits` | Un audit par prospect : domaine audité, rapport figé (constats, sujets), deux jetons de 256 bits qui ne changent jamais (la page, la désinscription), date de la première consultation (037). `leads` reçoit `opposed_at` : désinscrit, sans adresse (037) |
| `lead_messages` | Une ligne par prospect et par étape (premier e-mail, relance) : statut (prêt, validé, en cours d'envoi, envoyé, écarté, expiré, en échec), suite (réponse, rebond, plainte), corrections de l'opérateur, rendu figé à la validation (objet, HTML, texte, en-têtes), tentatives, dates (038). Unique par prospect et par étape. Deux suites de plus, client et refus, et l'auteur de la validation : l'opérateur ou un segment automatique (039) |
| `lead_auto_segments` | Les segments (groupe d'activité × région) passés en envoi automatique : chiffres au moment du passage, début, fin et sa raison (manuelle, plainte, rebonds). Une seule période ouverte par segment (039) |
| `lead_suppressions` | Empreinte de l'adresse ou SIREN, date, motif. **Jamais purgée** |
| `lead_sending_pauses` | Pauses de l'envoi : motif (manuelle, rebonds, plaintes), chiffres qui l'ont décidée, ouverture, levée. Une seule ouverte à la fois (038). **Écart assumé** : la table `lead_daily_caps` prévue ici n'existe pas ; le compte du jour et le palier se déduisent de `lead_messages.sent_at`, qui ne peut pas diverger d'un compteur |

Tables préfixées `lead_` pour séparer les données des prospects de celles des clients.

- **Droits** : RLS active sans politique, donc seule la clé de service lit et écrit, comme `email_outbox`. Puis
  `revoke truncate, references, trigger … from anon, authenticated` dans la même migration (la RLS ne protège pas de
  `TRUNCATE`). Aucune fonction SQL exposée à `anon`. Droits revérifiés après chaque migration (conseiller de sécurité
  Supabase).
- **Volume** : la collecte du jour écrit par lots (upsert de 500 lignes sur le SIREN ou le domaine), jamais une requête
  par entreprise dans une boucle. Valider puis envoyer un e-mail se fait en une transaction, et l'unicité de
  `lead_messages` interdit le double envoi.
- **Index** sur SIREN, domaine, statut, score et dates ; toutes les listes du back-office sont paginées.
- **Migrations** idempotentes, prouvées en local (`npm run db:local:reset -- --keep`, `npm run test:db`), appliquées à
  la main **avant** le merge de la PR qui en dépend. On régénère `db/000_baseline.sql` ensuite.
- **Un domaine appartient à la première entreprise** qui l'a obtenu (036) : un homonyme dont le nom le suggère plus
  tard ne le prend pas, seule une preuve par le SIREN le reprend (035). Avant 036, le dernier candidat écrivait son
  SIREN par-dessus, même sur un domaine prouvé.
- **Un site qui déclare deux SIREN** reste au premier qui l'a prouvé, et peut porter le prospect de l'autre. Effacer
  la première entreprise échoue alors (`leads_domain_fkey`) au lieu de laisser un prospect sans domaine : la purge
  de P6 donne d'abord le domaine à l'entreprise restante dont le prospect l'utilise (039, `db/lead-tracking.db.test.ts`).

### 4.5 Rendu et pages publiques

- **Back-office** (`/leads`) : composants serveur, écrans selon `docs/design.md` (jetons CNX, aucun style en ligne,
  `ConfirmDialog` pour écarter un prospect), sans jargon interne dans les textes.
- **Page d'audit** : rendue côté serveur à partir de l'audit **figé en base**, jamais en relançant un crawl à
  l'ouverture. Aucun script client. Mobile d'abord, moins de 2 s. Elle n'affiche que des données d'entreprise.
- **Les deux routes publiques** : jeton aléatoire de 128 bits au moins, réponse 404 pour un jeton inconnu ou expiré,
  limite de débit par IP (`lib/rate-limit.ts`), en-têtes stricts (CSP sans `unsafe-inline`, `frame-ancestors 'none'`,
  `nosniff`). Elles ne lisent que l'audit ou le réglage de désinscription de leur jeton.

### 4.6 Le moteur ne doit pas en souffrir

- Le crawl des prospects est plafonné (pages par site, sites en parallèle) et tourne la nuit, hors des créneaux de
  génération.
- Chaque tâche du démarchage capture ses propres erreurs : une panne de Sirene ou d'AFNIC n'interrompt ni la génération,
  ni la publication.
- L'interrupteur des réglages coupe toute la prospection sans redéployer.

### 4.7 Qualité et livraison

Les commandes de la CI du moteur, inchangées. Les adaptateurs se testent sur des réponses enregistrées, jamais sur le
réseau. Chaque nouvelle table a son test RLS (`db/rls.db.test.ts`), et les deux pages publiques ont leur test
d'isolation contre le Supabase local, comme la désinscription de l'espace client.

Le développement se fait contre le **Supabase local**. En local, les e-mails du démarchage partent vers Mailpit et
nulle part ailleurs (`lib/email/config.ts` refuse tout autre SMTP hors production). Une recette par lot sur un jour
réel de créations, **sans envoi** avant P5.

**Sur le Mac actuel**, sans Docker : les tests de base (`npm run test:db`) tournent en CI, dans le job « base ». La
recette suit la méthode déjà validée pour L11 et L12 : les vraies sources (Sirene, AFNIC, sites des prospects) sont
lues pour de vrai, mais la base est remplacée par un faux qui sert des données et **refuse toute écriture**. Rien n'est
écrit en production.

---

## 5. Ce qu'il faut obtenir

| Élément | Pour quoi | Qui | Délai |
|---|---|---|---|
| Une clé SMTP Brevo réservée au démarchage | MAIL-5 : la révoquer coupe le démarchage sans toucher au reste | CNX | Avant P5 |
| Suivi d'ouverture et de clics de Brevo **coupé** pour ces envois | R9 : aucun pixel ; Brevo peut ajouter le sien | CNX + moi, vérifié sur un e-mail reçu | Avant P5 |
| Quota journalier du forfait Brevo | Les plafonds de R10 doivent tenir dedans, en plus des envois actuels | CNX | Avant P5 |
| Webhook Brevo (rebond définitif, plainte, adresse invalide, bloqué, désinscrit) vers `https://leads.cnx-solutions.fr/api/leads/brevo`, authentification Basic dont le mot de passe est le secret saisi dans `/parametres` | MAIL-6 : sans lui, aucune pause automatique, donc aucun envoi | CNX + moi | Avant le premier envoi |
| DNS `leads.cnx-solutions.fr` → le VPS, et son certificat | La seconde adresse | CNX | P0 |
| Compte API Sirene (portail-api.insee.fr) | SRC-1 | CNX | 1 jour, **à lancer dès P0** |
| De quoi appliquer les migrations en production depuis ce Mac (`.env.prod-db`, absent aujourd'hui), ou les coller dans l'éditeur SQL de Supabase | Les tables de P0, avant le merge de sa PR | CNX | Avant le merge de P0 |
| Compte API RNE (INPI) | SRC-3 | CNX | 1 jour |
| Politique de confidentialité des prospects, registre, analyse d'intérêt légitime | RGPD-2 | Je rédige, CNX valide | P0 |
| Compte La Poste (API courrier) | POST-1 | CNX | Avant P7 |

Les clés (API Sirene, RNE, SMTP Brevo du démarchage) se saisissent dans `/parametres`. Jamais dans le dépôt.

---

## 6. Découpage en lots

Ordre : le risque d'abord (légal, réputation d'envoi), puis la valeur.

| Lot | Contenu | Couvre | Dépend de | Taille |
|---|---|---|---|---|
| **P0** | Socle : aiguillage par adresse dans `proxy.ts` et trois chemins publics, procédure vhost et certificat, liste d'opposition (migration 031, règles, accès), écran « Prospection » vide, documents RGPD, section « Prospection » du `CLAUDE.md`, écrans dans `docs/design.md` | RGPD-1, RGPD-2 | — | 2 j |
| **P1** | Créations de la veille : Sirene + RNE, filtres d'entrée ; réglages de la prospection dans `/parametres` (clé Sirene, **interrupteur**), puisque c'est la première tâche qui tourne | SRC-1, SRC-2, SRC-3 | P0 | 3 j |
| **P2** | Domaines : liste AFNIC du jour + domaines candidats par entreprise | SRC-4, SRC-5 | P0 | 2 j |
| **P3** | Garde réseau du crawler (R12) **d'abord**, puis rapprochement, classe du site, adresse publiée, score, revue à J+30 / J+60 | QUAL-1 à QUAL-5, AUD-1 (garde) | P1, P2 | 5 j |
| **P4** | Mini-audit, page publique, gabarit d'e-mail, désinscription | AUD-1 à AUD-3, MAIL-1 à MAIL-3 | P3 | 3 j |
| **P5** | File de validation, envoi plafonné, pause automatique, relance, réponses | MAIL-4 à MAIL-8 | P4 | 4 j |
| **P6** | Suivi, taux par segment, envoi automatique par segment, « devenu client », purge (migration 039) | SUIV-1 à SUIV-4, RGPD-3 | P5 | 3 j |
| **P7** | Courrier postal pour les entreprises sans site | POST-1 | P6 + chiffres de P6 | 2 j |
| **P8** | Audit et e-mails refaits après la première nuit réelle : constats sûrs seulement, e-mail court, rien sur la façon de prospecter (migration 045) | AUD-1 à AUD-3, MAIL-1, MAIL-2 | P5 | 1 j |
| **P8b** | Ne plus écrire à un homonyme : sans SIREN, le site doit montrer l'adresse du siège (migration 046) | QUAL-1, R5 | P8 | 0,5 j |

| **P9a** | La place de chaque prospect sur Google Maps et son premier concurrent, dans la file d'envoi (§ P9, migration 050) | A1 à A4, A9 | P5 | 1 j |
| **P9e** | Les cabinets comptables déjà installés, un département par jour (§ P9, migration 051) | SRC-1, R6 | P9a | 0,5 j |
| **P9b** | Le nouvel audit : la place du prospect, le premier concurrent et ce qu'il a de plus, le test de Google sur téléphone (§ P9, migration 052) | A2, A5, A6, A8 | P9a | 1,5 j |
| **P9c** | Le nouvel e-mail : la place du prospect face au premier concurrent, en chiffres ; sans écart prouvé, pas d'e-mail (§ P9, migration 053) | A5, A6, A8, MAIL-1, MAIL-7, R8, R9, R13 | P9b | 1 j |
| **P9d** | Le nombre de clients qu'une des premières places peut amener, avec son calcul, dans l'audit et l'e-mail (§ P9, migration 054) | A6, A7 | P9c | 0,5 j |
| **P9g** | Les heures de chaque étape, la date prévue de chaque prospect et la raison d'un e-mail qui attend (§ P9) | — | P9c | 0,5 j |
| **P9h** | Un écran pour les audits, des onglets, un suivi qui s'ouvre (§ P9, migration 055) | A5, SUIV-1 | P9g | 0,5 j |
| **P10** | Les sites en préparation : se faire trouver dès l'ouverture, et l'outil du métier (§ P10) | A5, A6, A8, R8 | P9h | 1 j |
| **P9f** | Les boutiques en ligne : la recherche Google au lieu de Google Maps (§ P9f). F1 : les trier, les chercher, les montrer (migration 056). F2 : leur audit et leur e-mail (migration 057) | A2 à A8 | P9d | F1 : 1,5 j ; F2 : 1 j |

Chaque lot a sa branche, sa PR (lot, identifiants couverts, écarts assumés, tests avant → après), sa CI verte et sa
recette. **Aucun e-mail réel ne part avant P5**, et alors seulement depuis la file de validation.

**Definition of Done et recette, lot par lot.** Pour tous : lint, types et tests verts (`npm run lint`,
`npm run typecheck`, `npm test`, `npm run test:db`), aucune donnée personnelle dans les journaux ni dans la PR, le
cadrage coché. La recette se fait contre le Supabase local ; quand elle lit la production, c'est en lecture seule.

| Lot | C'est fini quand… | Recette |
|---|---|---|
| P0 | leads.cnx-solutions.fr répond derrière la barrière et mène à « Prospection » ; les trois chemins à jeton sont les seuls ouverts, sur ce nom seulement, et rendent 404 (leurs pages arrivent en P4) ; `lead_suppressions` existe avec RLS et aucun droit public | Tests de `proxy.ts` étendus (les deux noms, les trois chemins, leurs voisins refusés) ; `db/lead-suppressions.db.test.ts` ; `nginx -t` vert, puis `docs/deploiement.md` § 9.2 : les deux autres sites toujours en ligne |
| P1 | Les créations de la veille entrent filtrées, sans fiche en diffusion partielle, sans micro-entreprise ni SCI | Une journée réelle rejouée en local : nombre de créations lues, gardées, écartées et pourquoi |
| P2 | Les .fr de la veille et les domaines candidats sont enregistrés, chacun avec son résultat DNS | La même journée : domaines lus, candidats trouvés |
| P3 | La garde réseau refuse chaque adresse interne, redirections comprises ; chaque prospect a son rapprochement, sa classe, son adresse (ou son absence) et son score | Tests de la garde sur chaque plage ; sur la journée réelle : **part des prospects avec une adresse trouvée**, échantillon de rapprochements vérifiés à la main |
| P4 | Un audit et un e-mail se rendent pour un prospect, avec les trois mentions obligatoires, échappés, sans image distante ; la désinscription vaut pour toujours | Rendu à 375 px en moins de 2 s ; test d'injection ; un e-mail reçu dans Mailpit, sans pixel |
| P5 | Rien ne part sans validation ; les plafonds et la pause tiennent ; un message ne part qu'une fois | Premiers envois réels validés un par un ; en-têtes de l'e-mail reçu relus (désinscription en un clic, aucun suivi Brevo) |
| P6 | Les taux par segment sont justes ; un segment passe en automatique et se coupe ; « devenu client » crée le site ; la purge efface ce qu'elle doit | Chiffres recoupés à la main sur une semaine ; purge rejouée en local |
| P7 | Une lettre part pour un prospect sans site ni e-mail, une seule fois | Une lettre test envoyée à CNX |

**Si le délai serre, on coupe** : SRC-3 (RNE), QUAL-5 (revue à J+30 / J+60), SUIV-3 (envoi automatique) et P7.

**On ne coupe jamais** : R1 (exclusions), R8 (mentions du premier e-mail), R12 (garde réseau du crawler), R13
(échappement), MAIL-3 (désinscription), MAIL-6 (pause et interrupteur), la liste d'opposition et les plafonds d'envoi
(R10).

---

## 7. Décisions à prendre

| # | Question | Recommandation |
|---|---|---|
| 1 | Sources V1 | ✅ Créations d'entreprises + domaines .fr croisés (décidé le 11/12) |
| 2 | Canal | ✅ E-mail d'abord, courrier en lot suivant (décidé le 11/12) |
| 3 | Envoi automatique dès le départ ? | ✅ Validation humaine d'abord, puis automatique par segment (décidé le 11/12) |
| 4 | Où le construire | ✅ Dans le moteur : même code, même conteneur, même base, même déploiement, servi aussi sur leads.cnx-solutions.fr (décidé le 11/12) |
| 5 | Micro-entrepreneurs | ✅ Exclus en V1 (R3), validé par CNX le 22/12. À tester ensuite sur deux ou trois activités, une fois le reste rodé |
| 6 | Zone de départ | ✅ Toute la France (décidé le 11/12). La collecte dépassera de loin ce que les plafonds d'envoi permettent : c'est le score (QUAL-4, R2b) qui décide qui part chaque jour |
| 7 | Activités ciblées | ✅ Toutes, sauf les exclusions de R2 ; BTP et rénovation en priorité (R2b) (décidé le 11/12) |
| 8 | Expéditeur | ✅ contact@cnx-solutions.fr par Brevo (décidé le 11/12). La recommandation était un domaine dédié, avec les réponses renvoyées vers contact@ : l'annexe 7 des conditions de Brevo interdit les adresses récupérées sur Internet. Risque accepté par CNX, parades au § 8 |
| 9 | Relance | ✅ Une seule, à J+6, plus courte que le premier e-mail, validée à la main comme lui (P5) |
| 10 | Le dépôt est public : que rendre visible ? | Le code, oui. Zones, activités, plafonds et gabarits d'e-mail vivent en base, dans les paramètres, pas dans le code |
| 11 | Rédaction des e-mails | ✅ Gabarit fixe + constats de l'audit, sans IA en V1 (validé par CNX le 22/12) : pas d'invention possible, coût nul. L'IA seulement si les taux de réponse le justifient |
| 12 | Appel à l'action | ✅ « Répondez à cet e-mail », pas de prix dans l'e-mail (validé par CNX le 22/12). Un créneau de 15 minutes reste possible plus tard |
| 13 | Échéance | ✅ Aucune date : lot par lot, premiers e-mails réels à la fin de P5, soit environ 19 jours de travail (décidé le 11/12) |
| 14 | Graphe de connaissances | ✅ Reconstruit le 11/12 à partir du code seul (`graphify update`, sans IA) : 5 137 nœuds. Gardé hors du dépôt |
| 15 | Exclusions vues à la recette de P1 | ✅ Écartés en plus (décidé le 17/12), après la journée réelle du 16/12 où ils passaient les règles : sièges sociaux 70.10 (134, le code de la plupart des holdings ; 64.20Z n'en attrapait que 6), location immobilière 68.20 et indivisions (77), associations (114), sociétés étrangères non immatriculées (28). Gardées : 1 507 → 1 153 |
| 16 | Choix faits en P5 | ✅ Validés par CNX le 22/12 : pas de table `lead_daily_caps`, le compte du jour se déduit de `lead_messages.sent_at` ; seuil de plaintes lu à la lettre, une plainte sur moins de mille envois met l'envoi en pause ; la relance se valide à la main, comme le premier e-mail |
| 17 | Choix faits en P6 | ✅ Validés par CNX le 22/12 : un segment passe en automatique à partir de 20 envois en 90 jours, sans plainte, avec 3 % de rebonds au plus, et une seule plainte le coupe ; activités regroupées par division NAF (16 groupes), régions Insee ; « client » et « refus » sont des suites de l'e-mail envoyé ; « Devenu client » pré-remplit l'ajout d'un site sans le créer ; l'activité reste un code NAF ; les clients ne sont jamais purgés ; la fiche d'un désinscrit est gardée trois ans, son adresse effacée sur-le-champ |
| 18 | Ce que l'e-mail dit de sa source | ✅ Demandé par CNX le 23/12 : plus rien dans l'e-mail ni sur la page d'audit ; la source reste sur la politique liée, où le RGPD l'exige (art. 14) |

---

## 8. Risques

| Risque | Parade |
|---|---|
| **Brevo suspend le compte** (son annexe 7 interdit les adresses récupérées sur Internet) : le démarchage s'arrête, et avec lui tout ce que contact@cnx-solutions.fr envoie par Brevo | Risque accepté par CNX (décision 8). Plafonds bas (R10), validation humaine de chaque e-mail au départ, pause au premier seuil franchi (MAIL-6). **Au premier avertissement de Brevo** : interrupteur coupé, puis bascule vers un domaine dédié, qui ne demande qu'un changement de réglage (§ 4.2) |
| Plaintes qui pèsent sur la réputation de cnx-solutions.fr, donc aussi sur les e-mails habituels de CNX | Les mêmes parades ; chaque e-mail est utile au destinataire (audit de son propre site), une relance au plus |
| Plainte à la CNIL | Exclusions R1, mentions du premier e-mail (R8), opposition en un clic et définitive, pas de pixel, registre et analyse d'intérêt légitime prêts avant le premier envoi |
| Le démarchage gêne le moteur (mémoire, temps de tâche, panne d'une source) | Crawl plafonné et de nuit, erreurs capturées tâche par tâche, interrupteur (§ 4.6) |
| Chaque déploiement du démarchage redémarre aussi le moteur (~10 s) | La contrepartie assumée de l'instance unique (CLAUDE.md), comme pour tout lot du moteur |
| Les pages publiques ouvrent une brèche dans la barrière | Deux chemins exacts, avec jeton aléatoire, sur le modèle déjà testé de l'espace client ; tests de `proxy.ts` étendus |
| E-mail à la mauvaise entreprise (homonyme) | Preuve par le SIREN des mentions légales ; sinon l'adresse du siège sur le site **et** une validation humaine (R5). Relevé le 23/12 sur les 217 prospects avec une adresse : 110 prouvés par leur SIREN ; les 107 autres, relus avec cette règle, donnent 7 preuves, 46 indices et 54 sites écartés, dont toutes les grandes marques. La date d'enregistrement d'un domaine (WHOIS, RDAP) ne sert pas : ses conditions d'usage interdisent la prospection |
| Peu d'adresses trouvées : une entreprise de 15 jours a rarement un site | **Confirmé** par la recette de P3 (18/12, journée réelle du 16/12, en lecture seule) : 1 150 entreprises gardées, 182 domaines candidats avec un site, 10 entreprises avec un domaine retenu (toutes sur indice), **6 adresses, soit 0,5 %**. Sur 272 sites de la liste AFNIC du 17/12, 30 déclarent un SIREN, aucun celui d'une entreprise du 16/12. Revues à J+30 et J+60 (QUAL-5), qui changent l'ordre de grandeur : **6,3 %** des entreprises traitées le 18/11 et 6,0 % de celles du 19/10 ont une adresse le 19/12, la plupart prouvées par leur SIREN ; courrier en P7 |
| Une source change : lien AFNIC différent à chaque fois, quota Sirene de 30 requêtes par minute | Adaptateurs isolés et testés sur des réponses enregistrées ; alerte si une collecte rend zéro ligne |
| Le format du fichier quotidien AFNIC n'est pas documenté publiquement | ✅ Relevé le 18/12/2026 (P2) et décrit dans `src/adapters/leads/afnic.ts` ; un changement de format fait échouer la journée, nommée à l'écran, au lieu de la lire vide |
| Ciblage lisible dans un dépôt public | Réglages en base (décision 10) |
| **Un domaine piégé fait lire au crawler le réseau interne** (l'indexer connecté au compte Google, l'autre application du VPS, les métadonnées de l'hébergeur), et le résultat s'affiche sur une page d'audit publique | Garde réseau R12, posée et testée en P3 avant tout crawl d'un domaine inconnu ; ne se coupe jamais |
| Un site tiers glisse du code dans ses titres, et il ressort dans l'e-mail ou la page d'audit | Échappement R13 et son test d'injection |
| Poser le vhost ou le certificat de leads fait tomber l'autre application | Nouveau fichier seulement, `nginx -t` avant tout rechargement, `certbot --nginx -d leads…` qui n'édite que ce vhost, contrôle des deux autres sites (`docs/deploiement.md` § 9) |

---

## P9. Un vrai audit : sa place, son concurrent

Demandé par CNX le 29/12/2026 : l'audit ne disait rien du concurrent local, et restait trop général. P9a prépare la
matière dans la file de l'opérateur ; la page d'audit la reprend (P9b), puis l'e-mail (P9c). **P9a ne crée et n'envoie aucun
e-mail**, et ne touche pas à la pause d'envoi.

| # | Règle |
|---|---|
| A1 | Le métier et la ville se lisent **sur le site** du prospect, jamais dans son code NAF. Un modèle les lit, le code vérifie que le site les dit vraiment. Le modèle n'écrit aucune phrase qu'un prospect lira |
| A2 | Le concurrent est le premier résultat de Google Maps pour « métier ville », hors publicité, qui a un site à lui (ni réseau social, ni annuaire) et qui n'est pas le prospect |
| A3 | Une fiche est celle du prospect par son site ou son téléphone, jamais par son nom |
| A4 | « Absent » ne se dit que si vingt résultats au moins montrent un site ou un téléphone, si la recherche par son nom ne le trouve pas, et si aucune fiche ne porte ce nom. Sinon : « pas vu » |
| A5 | Un écart avec le concurrent se dit seulement s'il est prouvé par un chiffre lu, et s'il se voit. **Sans écart prouvé, pas d'e-mail** (P9c) |
| A6 | Chaque chiffre a sa date et, quand c'est possible, un lien pour le refaire |
| A7 | Le nombre de clients est une estimation, dite comme telle, avec son calcul. Sans volume donné par Google, il n'existe pas (P9d) |
| A8 | Sur un concurrent, des faits publics seulement, jamais en rouge. Une enseigne qui est le nom d'une personne ne se montre pas, ni son lien |
| A9 | Une entreprise qui vend des sites, du référencement ou de la publicité est signalée « à écarter » |

- **Google Maps ne sert jamais à trouver une entreprise ni une adresse** : seulement à situer un prospect venu de Sirene.
- **Rythme** : cinq prospects à 13 h 20 et cinq à 18 h 10, les jours de semaine, les experts-comptables d'abord (décision
  de CNX), puis le score. Une lecture ratée se retente deux fois. Si Google demande une vérification, plus aucune
  recherche pendant sept jours.
- **Le nombre d'avis** : « non affiché » n'est pas « aucun ». Google le cache à certains navigateurs sans compte, pas à
  celui du serveur : 80 fiches sur 80 le montraient le 29/12/2026.
- Commerces et restaurants : la liste ne montre ni site ni téléphone, les cinq premières fiches sont donc ouvertes.

---

### P9e. Les cabinets comptables déjà installés

La collecte ne voyait que les entreprises qui se créent : le 29/12/2026, 71 cabinets comptables en base, un seul
joignable. CNX veut les comptables d'abord, donc aussi ceux déjà en activité (décision du 29/12/2026).

- **Source** : Sirene, sièges actifs en 69.20 (les deux nomenclatures), créés depuis plus de 90 jours. Mêmes exclusions
  (R1 à R3), même liste d'opposition, même preuve du site (R5). Une entreprise déjà connue garde sa fiche.
- **Interrupteur** : la liste des départements de Paramètres > Prospection. Vide, rien n'est lu. Un département par jour,
  à 11 h, dans l'ordre saisi.
- **Fenêtre (R6)** : le mois qui suit la création n'a pas de sens pour eux. 180 jours à partir de la collecte.
- **Audit et e-mail depuis P9c** (053), avec les nouveaux : CNX avait refusé les anciens, 051 et 052 les écartaient donc.
- **Relevé du 29/12/2026**, en lecture seule, sur l'Aube et le Finistère : 274 cabinets lus, 204 gardés, 18 sites
  reconnus, **12 avec une adresse, soit 6 % des gardés**. Dix départements, dont Paris, en comptent 12 409.

### P9b. Le nouvel audit

La page `/a/<jeton>` répond, dans l'ordre : où est-il sur Google Maps, qui voit-on d'abord, qu'est-ce que le premier a
de plus, pourquoi on l'appelle avant, que donne le test de Google, par quoi commencer. Tout se vérifie d'un clic.

- **Rapport de version 2** (`lead_audits.report`, 052), toujours figé la nuit. Celui de version 1 s'ouvre encore. Chaque
  partie peut manquer : son bloc n'existe pas, rien n'est deviné. Un prospect sans clientèle locale n'a donc ni place ni
  concurrent, seulement le test et les constats sur son site.
- **Un écart n'est dit que s'il se voit** (A5, `comparison.ts`) : deux fois moins d'avis ou de pages, 0,3 point de note,
  une seconde d'affichage au-delà des 2,5 s que Google conseille. En dessous, la case est grise. Un nombre que Google
  n'affiche pas est « Non affiché », jamais zéro. Le concurrent n'est jamais en rouge.
- **A8, tranchée le 29/12/2026** : un prénom courant dans l'enseigne suffit à la cacher, avec son lien (« Un confrère »,
  `person-name.ts`). Un nom de famille seul (« Cabinet Dupont ») est une enseigne comme une autre. Un prénom rare passe.
- **Test de Google** : PageSpeed Insights, sur téléphone, pour les deux sites. Clé dans Paramètres > « Test de vitesse »,
  facultative. Google visite les sites lui-même : nos garde-fous réseau ne sont pas en jeu.
- **Refait la nuit** (`lead_audits_due`) : un audit d'avant, un audit dont la place a été lue depuis, et, trois jours après,
  un audit sans test. Un e-mail validé sur un audit refait revient « À valider » (règle de 045).
- **« Voir l'audit »** dans la file ouvre la page avec `?apercu=1` : ce n'est pas le prospect, l'ouverture n'est pas datée.

### P9c. Le nouvel e-mail

L'e-mail d'avant listait des défauts du site, ou disait à un prospect sur deux que son site était bien construit. Zéro
réponse sur 54 envois. Le nouveau montre une seule chose : où est le prospect, où est le premier.

- **Pas d'écart prouvé, pas d'e-mail** (A5, `emailGaps`, `comparison.ts`). Ne donnent donc pas d'e-mail : un prospect sans
  place lue ou sans concurrent, celui qui est déjà premier, et le deuxième ou troisième que rien d'autre ne sépare du
  premier. Conséquence assumée : les entreprises sans clientèle locale n'en reçoivent plus avant P9f.
- **La règle n'est écrite qu'une fois**, en TypeScript. L'audit enregistré garde le nombre d'écarts (`lead_audits.gaps`), et
  la nuit ne lit que lui. Vide (audit d'avant P9c) : l'audit est refait. Zéro : ce qui attendait expire. L'e-mail revient
  la nuit où un écart est prouvé, sauf s'il avait été écarté, ou expiré pour un motif (client, opposition).
- **Contenu** : la recherche faite, « vous » et « lui » en deux cases (place, avis), les pages et l'affichage des deux sites,
  la date du relevé, l'audit, le lien pour refaire la recherche, un seul geste à faire, la signature. L'objet dit le
  premier écart. Rouge pour le retard du prospect seulement (A8).
- **Place incertaine** : ni « Absent » ni « aucun avis », seulement ce qui a été lu.
- **Enseigne du concurrent** : échappée (R13), cachée si c'est le nom d'une personne (A8), et cachée si une messagerie la
  changerait en lien (adresse de site, numéro de téléphone).
- **Signature** : prénom et téléphone dans Paramètres > « Envoi de la prospection », jamais dans le code (dépôt public). Sans
  eux, aucun e-mail ne se rend. « Envoyer un exemple » envoie à l'expéditeur le vrai gabarit, sur une entreprise inventée.
- **Relance** (J+6) : les deux cases, l'audit, la promesse de ne plus écrire. Même règle A5. Les prospects écrits avant P9
  n'ont pas de place lue : ils n'ont donc pas de relance.
- **Les e-mails validés avant** sont revenus « À valider » avec la migration : leur texte figé était l'ancien.

### P9d. Le nombre de clients

« Quantifier le nombre de clients » (CNX, 29/12/2026), avec les outils en place. Le calcul s'affiche avec le résultat :
**recherches par mois × 12 à 15 % de clics × 1 visiteur sur 10 qui appelle**, arrondi vers le bas (`demand.ts`).

- **Recherches** : le volume de « métier ville » dans le planificateur de Google Ads. Une seule recherche par jour, après
  le dernier passage sur Google Maps, dix prospects au plus, à la suite de la file des campagnes et sous son plafond
  (`lib/leads/volumes.ts`, `lead_volumes_due`, 054). Le volume se lit dans le cache des campagnes (`keyword_metrics`).
- **Des tranches, pas des chiffres** : sans campagne active, le compte Google Ads ne donne que « 100 à 1 000 ». L'écart
  passe dans le résultat (1 à 15 clients par mois). Le jour où Google donne un chiffre exact, il se resserre sans rien changer.
- **Clics** : 14,8, 12,6 et 11,9 % pour les trois places (First Page Sage, septembre 2026, États-Unis ; lien dans l'audit).
  L'étude de BrightLocal, prévue au départ, donne 2,9 % à la troisième : ses 12 à 17 % ne valent pas pour « une des trois ».
- **1 visiteur sur 10 qui appelle** : une hypothèse, affichée « notre estimation ». Aucune étude sérieuse trouvée ; à valider
  par CNX, puis à remplacer par ses propres chiffres.
- **Par an** quand un mois donne moins d'un client : 10 à 100 recherches font 1 à 18 clients par an. Moins d'un par an :
  rien ne s'affiche.
- **Pas de bloc** sans volume, ni pour un prospect déjà parmi les trois premiers (`customersAtStake`). Le nombre de
  clients n'est pas un écart : il ne décide pas d'un e-mail (A5).
- **Volume arrivé après l'audit** : l'audit est refait la nuit suivante, sauf si son e-mail est validé ou parti.

### P9g. Les horaires, et pourquoi un e-mail attend

« Tu dis à chaque fois quand est-ce que ça tourne » (CNX, 30/12/2026). Les écrans et le planificateur lisent la même liste
d'heures (`src/core/domain/schedule/agenda.ts`, docs/design.md § 9.8).

- **L'ordre des étapes** : entreprises à 11 h ; sites, audits et e-mails à 1 h 30 ; place sur Google Maps à 13 h 20 et
  18 h 10 en semaine (depuis P9f, le tri des prospects à 6 h passe avant) ; volumes au passage de Google Ads qui suit. Un prospect situé l'après-midi a donc son e-mail la nuit d'après.
- **La date de chaque prospect** (`forecast.ts`) : son rang dans la file de Google Maps (`lead_standings_queue`), cinq par passage. Une prévision : un
  comptable collecté demain passe devant. Au-delà des cent premiers, la file dit seulement « pas avant ».
- **Un e-mail bloqué** : son audit date d'avant la comparaison (`gaps` vide) et la nuit n'arrive pas à le refaire, parce que
  le site s'ouvre sur une page d'attente ou réservée, ou ne répond pas. Le 30/12, les neuf e-mails « à valider » étaient
  dans ce cas, et les neuf sites répondaient : « Bientôt en ligne » n'est pas « ne répond pas », la file dit la raison,
  donne le prochain essai, et ne les compte plus à valider.

### P9h. Voir les audits, et des écrans qui répondent

« Je ne vois pas les nouveaux types d'audit […] et même les boutons, suivi, etc., ne marchent pas » (CNX, 30/12/2026).

- **Les audits étaient invisibles** : 183 du nouveau modèle en base, aucun écran pour les lire. Un audit ne se voyait que
  derrière son e-mail, et sans écart prouvé il n'y a pas d'e-mail (A5). `/leads/audits` les liste tous, dit où en est
  chacun et ouvre la page telle que le prospect la verra, sans compter une ouverture.
- **Les boutons semblaient morts** : « Suivi » mettait 8 secondes à répondre, puis la base coupait la lecture, et rien ne
  bougeait à l'écran. Deux causes, deux corrections. En base, `lead_activity_group` et `lead_region` coûtaient à elles
  seules 80 % du temps, comptées pour 12 000 entreprises ; réécrites en PL/pgSQL (055), mêmes réponses, quatre fois moins
  de temps. À l'écran, chaque lien cliqué tourne jusqu'à l'arrivée de la page (`LinkPending`).
- **Les mêmes chiffres gardent l'envoi automatique** (`guardSegments`, à chaque passage d'envoi) : 055 le soulage aussi.
- **Quatre onglets** au lieu de liens « Retour » : vue d'ensemble, audits, e-mails, suivi.

### P9f. Les boutiques en ligne (F1, F2)

Personne ne cherche une boutique en ligne par ville : Google Maps ne dit rien d'elle, et elle restait sans concurrent,
donc sans e-mail. F1 la trie, la cherche sur Google et la montre dans `/leads/audits` ; F2 refait son audit face à la
boutique qui passe devant, et prépare son e-mail.

**Trier d'abord.** Le site d'un prospect n'était lu qu'au moment de le chercher sur Google Maps, dix par jour : une
boutique voyait sa fenêtre se fermer avant d'être lue. Chaque matin à 6 h, tous les prospects de la nuit se lisent
(`lib/leads/reading.ts`) ; Google Maps ne prend plus que les métiers d'une ville.

| Règle | Ce qu'elle dit |
|---|---|
| B1. Le produit | Deux à quatre mots, tous lus sur le site, accueil ou fiches de produits. Google doit proposer au moins une recherche plus longue ; sinon la forme courte du produit, puis le produit suivant |
| B2. Le concurrent | La première **boutique spécialisée** de la page qui vend en France. Jamais une grande enseigne, une place de marché, un comparateur, un média ni la marque : des listes que le modèle ne peut pas contredire (`listedKind`). Un site illisible se saute |
| B3. La première page | Qui la tient se montre toujours, concurrent ou non |
| B4. Sans concurrent | Une seule recherche de plus : le produit suivant, sinon une recherche plus précise que le site porte aussi. Puis « aucune boutique comparable » |
| B5. Les mots | « Pas sur la première page de Google », jamais « absent de Google » |
| B6. Inconnu de Google | « Google ne montre aucune page de son site » seulement quand Google l'a répondu : une panne n'est pas un zéro (`lib/serp/first-page.ts`) |
| B7. Les clients d'abord | 100 recherches SerpApi sont gardées pour leurs pages sur un mois entier, au prorata des jours qui restent avant le renouvellement ; compte illisible, aucune recherche. Dix boutiques par jour au plus, celle dont la fenêtre se ferme d'abord |
| B8. Non cherchées | Site en préparation (P10), précommande seule, site qui n'est pas en français, vente aux revendeurs |
| B9. Une page pour ce produit | Une adresse du site, ou un lien de son accueil, qui porte tous les mots cherchés ; la fiche d'un article parmi d'autres n'en est pas une. « Pas trouvée » ne se dit que si le plan du site a été lu en entier, qu'il montre des produits et que rien n'en approche, même à un mot près (`shelf.ts`) |
| B10. L'IA de Google | « Sa réponse renvoie vers ce concurrent » seulement si elle est lisible sans une recherche de plus, d'après ses liens |

| B11. Pas d'écart, pas d'e-mail | Une raison d'écrire : sa place (hors des trois premières), pas de page pour ce produit, un affichage nettement plus lent. Deux raisons se suffisent sans concurrent : son accueil demande à Google de ne pas l'afficher (`noindex`), ou Google ne montre aucune de ses pages. Le nombre de produits se montre, il ne suffit jamais |

Un site se reconnaît à son **nom d'hôte**, jamais à un texte : l'adresse d'une boutique peut contenir le nom d'une autre.

**Essayé le 31/12/2026** sur neuf boutiques ouvertes : un concurrent comparable pour sept d'entre elles, aucune n'était
sur la première page pour ce qu'elle vend.

En base (056) : `lead_standings` dit la clientèle lue (`audience`), les produits et la page de Google ; ses nouvelles
réponses (`waiting`, `listed`, `unlisted`…) n'étaient lues ni par les audits, ni par les volumes avant F2.
`lead_standings_queue` rend les trois files ; `lead_standings_due` (050) ne sert plus.

**F2, l'audit et l'e-mail** (01/01/2027, migration 057). La boutique se cherche à 6 h, son audit se refait la nuit
suivante : les deux boutiques sont lues de la même façon (`auditShop`) et testées par leur accueil. Le rapport y gagne
une partie `shop` ; un rapport d'avant, sans cette clé, s'ouvre toujours.

- **La page** (`components/leads/AuditShop.tsx`) : sa place, qui ses clients voient d'abord, le tableau face à la première
  boutique comparable, pourquoi on la trouve avant, les visites à gagner, par quoi commencer.
- **L'e-mail** (`lib/leads/email-shop.ts`) : le même ordre en plus court, moins de 230 mots, mentions comprises.
- **Les visites, pas les commandes** : recherches par mois × clics sur une des trois premières places (0,8 à 3,6 % quand
  Google affiche une réponse de son IA, 5,8 à 22,6 % sinon), le calcul à côté du chiffre. Compter une commande pour 50 à
  100 visites demanderait plus de 10 000 recherches par mois pour en montrer une : ce chiffre ne se dit pas.
- **Le volume** se demande à Google Ads par la même file que les métiers d'une ville ; quand il arrive, l'audit se refait
  une fois, jamais sous un e-mail validé ou parti.
- Une enseigne qui peut être le nom d'une personne perd son nom **et** son adresse dans le rapport (A8).

---

## P10. Les sites en préparation

**Demandé par CNX le 30/12/2026** : une entreprise dont le site est en construction n'a rien à corriger, mais elle a
besoin de remonter dans les recherches, et d'un outil pour travailler. Lui proposer les deux, avec des chiffres.

**Jusque-là**, un site qui s'ouvre sur « Bientôt en ligne » n'avait pas d'audit, donc pas d'e-mail : il attendait
d'être lancé, puis sortait de la fenêtre de contact.

**Relevé en production le 30/12** : 75 entreprises ont un site en construction, 10 publient une adresse, 9 sont encore
dans leur fenêtre. Les 65 autres ne peuvent pas recevoir d'e-mail : leur page d'attente n'en donne aucune. Relus avec la
règle ci-dessous, les 9 sont reconnus : 7 s'annoncent (« bientôt en ligne », « lancement bientôt »…), 2 demandent à
Google de ne pas les afficher.

| Sujet | Règle |
|---|---|
| Reconnaître | La page s'annonce dans une formule connue, qui se cite (`announcement`) ; ou elle est fermée à Google et compte moins de 300 mots. La page d'accueil d'un serveur, une page vide ou en maintenance n'annoncent rien : toujours pas d'audit |
| Ne rien reprocher | Ni constat, ni test de vitesse : une page d'attente est normale |
| Chiffrer | Son premier concurrent sur Google Maps (avis, note, pages) et le nombre de clients (A7), quand sa recherche a été faite. Sinon une étude publiée, nommée et liée : 73 % des pages des dix premiers résultats ont plus de 3 ans (Ahrefs, 2025, 1,3 million de recherches aux États-Unis) |
| Proposer | Être trouvé dès l'ouverture : fiche Google, une page par service, premiers avis. Puis l'outil de son métier, d'après son code NAF (`toolFor`) : chantiers, véhicules, stock, commandes, trajets, inscriptions, rendez-vous, ou un CRM. Un code « autres… » ne dit rien du métier : CRM. Un éditeur de logiciels n'en reçoit pas en offre |
| L'IA | Elle prépare (un devis, une réponse, une relance), la personne valide. Aucune promesse de plus |
| Compter | Un site en préparation est à lui seul une raison d'écrire (`reasonsToWrite`, gardée dans `lead_audits.gaps`) |
| Suivre | Sans test de vitesse, l'audit se refait tous les trois jours (052) : un site qui ouvre repasse seul à l'audit habituel |

L'e-mail et la page de l'audit ont leurs propres textes (`lib/leads/launch-text.ts`), avec les mêmes obligations que
les autres : signature, mentions (R8), aucune image (R9), échappement (R13), relance unique (MAIL-7). La finalité écrite
dans l'e-mail, la politique de confidentialité et le registre dit désormais aussi « logiciels sur mesure ».

Aucune migration : la nuit prépare déjà sur un nombre d'écarts positif, et `lead_audits_due` rend déjà l'activité.

**Trouvé à la recette, corrigé dans le même lot** : un e-mail validé disparaissait aussi de « Validés », et une ligne
marquée « A répondu » de « Envoyés », jusqu'au rechargement de la page. La file cachait la ligne cliquée par son seul
identifiant ; elle la cache maintenant dans l'état où elle a été cliquée (`components/leads/clicked-rows.ts`). Les trois
composants à boutons de la prospection relisent l'écran par `useScreenRefresh`, comme le reste de la console.

---

## Sources des recherches (11/12/2026)

- [API Sirene — données ouvertes et diffusion partielle (data.gouv.fr)](https://www.data.gouv.fr/dataservices/api-sirene-dont-unites-a-diffusion-partielle) ·
  [Demander la modification de son statut de diffusion (INSEE)](https://www.insee.fr/fr/information/7456564) ·
  [Quota de l'API Sirene (INSEE)](https://www.insee.fr/fr/information/9019311)
- [Accès à l'API RNE (INPI)](https://www.inpi.fr/ressources/formalites-dentreprises/acces-lapi-formalite-rne) ·
  [Licence des données RNE](https://inpi.fr/sites/default/files/Licence%20donn%C3%A9es%20RNE_2024_0.pdf)
- [API BODACC (data.gouv.fr)](https://www.data.gouv.fr/dataservices/api-bulletin-officiel-des-annonces-civiles-et-commerciales-bodacc)
- [Open data du .fr (data.gouv.fr)](https://www.data.gouv.fr/datasets/open-data-du-fr-1) ·
  [Réutilisation des données .fr (AFNIC)](https://www.afnic.fr/en/products-and-services/fr-and-associated-services/shared-data-reuse-fr-data/) ·
  [Politique d'accès aux données (AFNIC)](https://www.afnic.fr/wp-media/uploads/2022/12/afnic-politique-acces-donnees-2023-01-01.pdf)
- [Politique CZDS (ICANN)](https://portal.icann.org/servlet/servlet.FileDownload?file=00P6100000FPC9NEAX) ·
  [Politique CZDS de GoDaddy](https://www.godaddy.com/en/legal/agreements/godaddy-czds-policy)
- [Prospection par courrier électronique (CNIL)](https://www.cnil.fr/fr/la-prospection-commerciale-par-courrier-electronique) ·
  [Prospection par téléphone (CNIL)](https://cnil.fr/fr/prospection-commerciale-par-telephone-hors-automate-dappel-quelles-sont-les-regles) ·
  [Pixels de suivi dans les courriels (CNIL)](https://cnil.fr/fr/recommandation-pixel-suivi-courriels)
- [Sanction Solocal, 900 000 € (CNIL)](https://cnil.fr/fr/sanction-de-900-000-euros-societe-solocal-marketing-services) ·
  [Sanction Caloga, 80 000 € (CNIL)](https://www.cnil.fr/fr/sanction-de-80-000-euros-societe-caloga) ·
  [Bilan des sanctions 2025 (CNIL)](https://cnil.fr/fr/bilan-sanctions-2025)
- [Places API : règles de stockage (Google)](https://developers.google.com/maps/documentation/places/web-service/policies)
- [Expéditeurs en masse (Google)](https://support.google.com/a/answer/14229414)
- [API Lettre (La Poste)](https://www.laposte.fr/entreprise-collectivites/vos-envois-facilites-avec-api)
- [Politique anti-spam de Brevo, annexe 7](https://www.brevo.com/fr/legal/antispampolicy) ·
  [Brevo : politique anti-spam (centre d'aide)](https://help.brevo.com/hc/en-us/articles/209405205)
