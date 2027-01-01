# Prospection — registre, intérêt légitime, information des prospects

Documents de conformité du démarchage (`docs/cadrage-leads.md`, RGPD-2), rédigés au lot P0, **à valider par CNX
avant le premier envoi (P5)**. Ils ne remplacent pas l'avis d'un juriste.

---

## 1. Fiche du registre des traitements (RGPD art. 30)

| Rubrique | Contenu |
|---|---|
| Responsable | CNX Solutions |
| Traitement | Prospection commerciale d'entreprises nouvellement créées et de cabinets comptables en activité (P9e) |
| Finalité | Proposer à une entreprise un site, son référencement et un logiciel adapté à son métier (P10), avec un audit de son propre site : dans le mois qui suit sa création, ou dans les 180 jours qui suivent sa collecte pour un cabinet comptable en activité |
| Base légale | Intérêt légitime (art. 6.1.f), analysé au § 2 ; prospection entre professionnels par e-mail, sur une offre en rapport avec l'activité (art. L.34-5 du CPCE) |
| Personnes concernées | Entreprises nouvellement créées, toute la France ; cabinets comptables en activité des départements choisis par CNX. **Exclues en V1** : micro-entrepreneurs et entrepreneurs individuels, sociétés civiles, holdings, administrations, fiches Sirene en diffusion partielle |
| Données | Dénomination, SIREN, activité (NAF), forme juridique, adresse du siège, date de création ; nom de domaine et constats techniques sur le site, numéros d'entreprise (SIREN) que le site affiche, pour le rapprocher de la bonne entreprise ; adresse e-mail **publiée par l'entreprise sur son site**, avec la page où elle a été lue ; métier et ville lus sur ce site, place, note et nombre d'avis de sa fiche sur Google Maps, et des trois premiers résultats de la même recherche : enseigne, note, nombre d'avis, site (P9a, P9b) ; pour une boutique en ligne, les produits lus sur son site, sa place sur Google et les sites de la première page (P9f) ; notes de vitesse et de qualité de son site et de celui du premier concurrent, données par Google PageSpeed (P9b) ; pour deux boutiques, le nombre de produits que leur plan du site affiche (P9f) ; e-mails préparés et envoyés, réponses, rebonds et plaintes signalés par Brevo, suites notées par CNX (réponse, devenue cliente, refus), date de première ouverture de la page d'audit, opposition. **Aucune donnée de dirigeant** |
| Sources | Répertoire Sirene (INSEE), Registre national des entreprises (INPI), liste des .fr enregistrés (AFNIC), site de l'entreprise ; résultats publics de Google Maps et de Google, pour sa place seulement ; Google PageSpeed Insights, pour le test des sites |
| Destinataires | CNX Solutions. Sous-traitants : Supabase (base de données), l'hébergeur du serveur, Brevo (envoi des e-mails), OpenAI ou Anthropic (lecture du métier, de la ville et des produits dans le texte public du site, P9a, P9f ; lecture de l'accueil des boutiques de la première page de Google, P9f). SerpApi reçoit le produit cherché et l'adresse du site d'une boutique en ligne, et rien d'autre (P9f). Google (PageSpeed Insights) reçoit l'adresse du site à tester, et rien d'autre (P9b) ; Google Ads, des recherches « métier ville » ou le produit que vend une boutique, sans rien qui désigne une entreprise (P9d, P9f) |
| Transferts hors UE | **À vérifier par CNX** : région du projet Supabase, contrat de sous-traitance (DPA) de Brevo, de Supabase, d'OpenAI, d'Anthropic et de SerpApi. Ces trois derniers sont des sociétés américaines : le transfert est à encadrer |
| Durées | Prospect : 3 ans au plus après le dernier contact — dernier e-mail préparé ou envoyé, réponse ou autre suite, première ouverture de la page d'audit (le « dernier contact émanant du prospect » de la CNIL), désinscription —, ou après la collecte s'il n'y en a eu aucun ; puis suppression automatique chaque nuit, avec ses audits et ses e-mails (RGPD-3, P6). Une entreprise devenue cliente n'est pas effacée : ses données relèvent alors de la relation client. Opposition : l'adresse est effacée sur-le-champ (P4) ; l'empreinte de l'adresse ou le SIREN sont conservés sans limite, pour ne jamais recontacter ; la fiche de l'entreprise suit la règle des 3 ans, ce qui garde aux plafonds et aux pauses l'historique des plaintes. Domaine de la liste AFNIC qu'aucune entreprise n'a réclamé : 60 jours, puis suppression automatique (P2), avec ce que la lecture de son site a trouvé ; l'adresse e-mail d'un tel site n'est pas gardée du tout s'il ne déclare aucun SIREN (P3) |
| Sécurité | Base accessible par la seule clé de service, côté serveur (RLS sans politique, aucun droit aux rôles publics) ; adresses jamais écrites dans les journaux ; pages publiques ouvertes par un lien aléatoire, sans autre donnée que celle de l'entreprise ; application fermée par un secret ; les événements de Brevo (rebond, plainte, désinscription) arrivent par un point d'entrée fermé par son propre secret, et sont rattachés au message par son identifiant, jamais par l'adresse |

---

## 2. Analyse d'intérêt légitime

**1. L'intérêt est-il légitime ?** Oui. La prospection commerciale est citée comme intérêt légitime possible
(considérant 47 du RGPD). L'offre (site, référencement, logiciel de gestion du métier) concerne directement l'activité de l'entreprise démarchée,
ce qu'exige le régime de la prospection entre professionnels.

**2. Le traitement est-il nécessaire, et limité au nécessaire ?**
- Uniquement des données d'entreprise, publiques (Sirene, RNE, AFNIC) ou publiées par l'entreprise elle-même (son
  site, son adresse de contact).
- Aucune donnée de dirigeant, aucune adresse devinée. Aucune entreprise ni aucune adresse trouvée par une source dont
  les conditions interdisent la prospection (fichiers de zone .com, WHOIS, Google Maps, LinkedIn).
- Google Maps sert à une seule chose (P9a) : voir la place d'un prospect **déjà connu par Sirene** sur la recherche de
  son métier dans sa ville, et le premier concurrent. Dix prospects par jour ouvré, sans compte, et plus rien pendant sept
  jours si Google demande une vérification.
- La recherche Google sert à la même chose pour une boutique en ligne **déjà connue par Sirene** (P9f) : sa place sur ce
  qu'elle vend, et la boutique qui passe devant. Dix boutiques par jour au plus, deux ou trois recherches chacune. Aucune
  entreprise n'est ajoutée aux prospects à partir de cette page.
- Une enseigne de Google Maps, ou l'adresse d'une boutique, peut être le nom d'une personne (artisan, avocat, comptable). L'audit et l'e-mail
  envoyés au prospect ne donnent alors ni ce nom ni le lien de son site (P9b, P9c, règle A8).
- Le texte public du site est lu par un modèle d'IA pour en tirer le métier et la ville, ou les produits d'une boutique, **sans ses adresses e-mail ni ses
  numéros de téléphone**, retirés avant l'envoi. Il peut contenir le nom de personnes que le site cite ; rien de ce nom
  n'est demandé ni gardé.
- Lecture des sites mesurée (P3) : l'accueil et trois pages au plus (mentions légales, contact, à propos), plus trois
  fiches de produits au plus pour savoir ce que vend une boutique (P9f), sous un nom
  de robot qui renvoie à cnx-solutions.fr (`CNXBot`), en respectant `robots.txt` ; un site fermé par `robots.txt` ou par
  une vérification anti-robot n'est pas lu. Une seule adresse gardée par site, de préférence une boîte générique
  (contact, accueil), et seulement au nom du site lui-même. Une entreprise sans site à sa première lecture est revue
  deux fois, un et deux mois après sa création (P3c), puis plus jamais.
- Aucun suivi d'ouverture (pixel), conformément à la recommandation de la CNIL du 14/04/2026.

**3. Les droits des personnes l'emportent-ils ?** Non, au vu des garanties :
- **Attentes raisonnables** : une entreprise qui publie une adresse de contact sur son site peut s'attendre à être
  sollicitée pour des services en rapport avec son activité, a fortiori juste après sa création. Pour un cabinet
  comptable déjà installé (P9e), cet argument de la création ne joue pas : restent l'adresse publiée sur son site, une
  offre qui concerne la recherche de clients du cabinet, et toutes les garanties ci-dessous.
- **Exclusions** : fiches Sirene en diffusion partielle (opposition à la prospection, art. R.123-224 du Code de
  commerce), liste d'opposition consultée avant la collecte et avant chaque envoi, clients existants, personnes
  physiques en V1.
- **Information dès le premier message** (§ 3), opposition en un clic, **définitive**.
- **Pression limitée** : un e-mail et une relance au plus, plafonds d'envoi quotidiens, validation humaine de chaque
  e-mail au départ, pause automatique si les plaintes ou les rebonds montent.
- **Durées courtes** (§ 1) et purge automatique.

**Conclusion** : l'intérêt légitime peut fonder ce traitement tant que ces garanties restent en place. Elles font
partie de ce qui « ne se coupe jamais » au § 6 du cadrage.

---

## 3. Ce que dit le premier e-mail (R8)

Depuis P8 (décision de CNX du 23/12/2026), l'e-mail ne dit plus où l'entreprise a été trouvée. L'information est donnée
en deux niveaux, dès le premier message : l'essentiel dans l'e-mail, le reste (dont la **source** des données, art.
14.2.f) sur la page qu'il lie. Le gabarit refuse de se rendre sans ces trois éléments :

> CNX Solutions écrit à {dénomination} pour lui proposer ses services de création de site, de référencement et de logiciels sur mesure.
> {Vos données et vos droits : lien vers la politique de confidentialité} · {Ne plus recevoir nos messages : lien}

**La source ne peut pas disparaître de la politique de confidentialité** : c'est elle qui rend l'e-mail court possible.

En-tête technique en plus : `List-Unsubscribe` et `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058),
pointant vers `/api/leads/desinscription/<lien>`.

---

## 4. Politique de confidentialité des prospects

Le lien du premier e-mail doit mener à une page qui reprend le § 1 en langage courant : qui traite, pourquoi, quelles
données, d'où elles viennent, combien de temps, à qui elles vont, et comment exercer ses droits (accès, rectification,
opposition, effacement, réclamation auprès de la CNIL).

**Publiée en P4 sur `leads.cnx-solutions.fr/confidentialite`** (`app/(prospect)/confidentialite/page.tsx`), à
garder en accord avec le § 1. La recommandation du P0 était une section de la politique de cnx-solutions.fr : elle
reste possible, il suffira alors de changer le lien du gabarit. **À vérifier par CNX** avant le premier envoi : les
transferts hors UE (§ 1), que la page ne mentionne pas tant qu'ils ne sont pas vérifiés.

P8 l'a allégée : elle nomme les sources (Insee, INPI, Afnic, le site de l'entreprise) sans décrire la méthode. P9a y
ajoute les résultats publics de Google Maps et la lecture du site par un modèle d'IA, P9b le test de vitesse de Google,
P9f les résultats de Google et SerpApi pour les boutiques en ligne.
