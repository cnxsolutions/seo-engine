# SEO Engine — instructions de travail

Moteur SEO : analyse un site, planifie un calendrier editorial, genere les pages
avec un LLM, les publie (WordPress, Next.js/GitHub, Sanity, Google Business
Profile), puis mesure via Search Console. Next.js 16, Supabase, TypeScript.

---

## La contrainte qui prime sur tout

**Le planificateur `node-cron` tourne DANS le process Next.js.**
`instrumentation.ts` appelle `initScheduler()` au demarrage
(`lib/scheduler/cron.ts`), et son garde-fou d'idempotence — `runningJobs` — est
une `Map` **en memoire**, locale au process.

Consequence : **une seule instance, toujours.** Deux process sur la meme base
font tourner deux crons, generent chaque creneau deux fois et **publient les
articles en double sur le site du client**.

Ne jamais proposer, et refuser si on le demande sans avoir d'abord retire le
cron du process : `--scale`, `replicas > 1`, Swarm, Kubernetes, un deploiement
« rolling », une plateforme serverless ou scale-to-zero (Vercel, Cloud Run). La
micro-coupure de ~10 s a chaque deploiement est la contrepartie assumee de cette
architecture, pas un defaut a corriger.

**Ne developpe jamais contre la base de production.** Le planificateur demarre
**aussi** en `npm run dev` : un `.env.local` pointant sur la base de prod publie
pour de vrai, en concurrence avec le VPS. Developpement, tests et recette se
font **contre le Supabase local** (`npx supabase start`, Docker), avec des sites
de demonstration sans identifiants de publication — mis en place au L0 du
chantier en cours, voir [`docs/cadrage.md`](docs/cadrage.md) § 4.8. La
production n'est touchee que pour appliquer une migration avant un merge.

**Les heures de toutes les taches vivent dans `AGENDA`**
(`src/core/domain/schedule/agenda.ts`), et nulle part ailleurs : `cron.ts` les
suit par `scheduleAt`, les ecrans les annoncent (`lib/schedule`, page
`/horaires`). Une tache nouvelle s'ajoute aux deux : son heure dans `AGENDA`, sa
ligne dans `lib/schedule/tasks.ts`. Ce qui ne peut pas tourner dit pourquoi, et
n'annonce aucune heure.

---

## Commandes

```bash
npm run dev          # http://localhost:3000
npm run lint         # ESLint          — 0 erreur attendue (33 warnings tolerees)
npm run typecheck    # tsc --noEmit    — 0 erreur attendue
npm test             # Vitest          — 3 446 tests (295 fichiers), tous verts
npm run build        # build local (sans sortie standalone, voir next.config.ts)
```

Les trois commandes du milieu sont **exactement** celles de la CI. Les lancer
avant de pousser coute quinze secondes et evite un aller-retour de trois minutes.

Node 22 (`.nvmrc`), source unique pour la CI, Docker et le poste local.

La base de developpement est un **Supabase local** (Docker Desktop doit tourner) :

```bash
npm run db:local:start   # API :54321 · Postgres :54322 · Studio :54323 · Mailpit :54324
npm run db:local:reset   # baseline + migrations + demonstration (sites fictifs, campagnes inactives)
npm run test:db          # tests d'integration *.db.test.ts (357) — rejoues en CI dans le job « base »
```

`.env.local` pointe sur cette base ; il ne contient **aucun** acces a la
production. Details : [`db/README.md`](db/README.md) § 0.

Deux membres de demonstration ouvrent l'espace client en local :
`marie@martin-batiment.test` (Plomberie Martin, Toitures Lambert) et
`luc@electricite-durand.test` (Electricite Durand). Le code arrive dans Mailpit,
http://127.0.0.1:54324 — aucun e-mail ne sort du poste.

---

## Le flux de developpement

```
branche feat/xxx  ->  PR  ->  CI verte  ->  squash merge  ->  prod en ~3 min
```

**Ne jamais pousser directement sur `main`.** Un push sur `main` declenche le
deploiement en production, sans relecture.

```bash
git checkout main && git pull
git checkout -b feat/ma-fonctionnalite
npm run lint && npm run typecheck && npm test
git push -u origin feat/ma-fonctionnalite && gh pr create --fill
```

Ce que fait la chaine :

| Declencheur | Workflow | Effet |
|---|---|---|
| Pull request | `ci.yml` | lint + types + tests, build Docker **sans** publication, et tests d'integration contre un Supabase local |
| Push sur `main` | `deploy.yml` | memes controles, image `ghcr.io/cnxsolutions/seo-engine:sha-<court>`, puis SSH vers le VPS : `pull`, bascule, attente du healthcheck, **retour arriere automatique** si le conteneur ne repond jamais |

Le VPS ne construit rien : il tire une image deja verifiee.

---

## Migrations SQL

Elles ne sont **pas** automatisees, deliberement. Elles s'appliquent a la main,
depuis le poste, **avant** de merger la PR qui en depend — le conteneur redemarre
trente secondes apres le merge, et echouerait sur une colonne absente.

Une migration s'ecrit et se prouve **en local d'abord**, puis part en
production par un geste explicite :

```bash
npm run db:local:reset -- --keep               # rejouee sur la base locale
npm run test:db                                # idempotence, RLS, demonstration
node scripts/db-migrate.mjs 021 --dry          # lire avant d'appliquer
node scripts/db-migrate.mjs 021 --prod=<ref>   # PRODUCTION : lit .env.prod-db, exige la ref du projet
```

Sans `--prod`, les scripts ne touchent **que** la base locale. `.env.prod-db`
(ignore par git, jamais lu par Next.js) est le seul fichier qui contient la
chaine de connexion de production.

Les fichiers vivent dans `src/adapters/infrastructure/database/migrations/`
(`001` a `057`), **jamais** dans `db/` ni dans `supabase/migrations/`. Ils
doivent etre idempotents (`IF NOT EXISTS`, `CREATE OR REPLACE`) : la base
elle-meme fait office de journal, il n'y a pas de table de suivi. Toute nouvelle
table active son RLS dans sa propre migration (`db/rls.db.test.ts`). Une
migration ne change jamais les colonnes rendues par une fonction d'une migration
anterieure : `CREATE OR REPLACE` le refuse, et `db/migrations.db.test.ts` rejoue
chaque migration sur la base a jour (039 lit donc a part ce que 038 ne rend pas).

`db/000_baseline.sql` est la **definition de reference du schema** : beaucoup de
tables ont ete creees a la main dans Supabase et n'apparaissent dans aucune
migration. **Regenerer apres toute modification faite dans le tableau de bord**,
sinon la baseline derive en silence — elle enregistre aussi l'etat RLS :

```bash
node scripts/db-baseline.mjs --prod=<ref>
```

---

## Production

- **URL** : https://seo.cnx-solutions.fr — fermee par `APP_ACCESS_SECRET`
  (HTTP Basic verifie par `proxy.ts` devant toutes les pages et routes `/api`,
  sauf `/api/webhook/wordpress` qui a son propre secret). Sans ce secret, ou
  avec moins de 16 caracteres, **tout repond 503** : la barriere refuse de
  tourner plutot que de s'ouvrir.
- **Serveur** : un VPS qui **heberge aussi une autre application en production**,
  derriere le meme nginx (adresse et details dans les secrets du depot, pas ici —
  ce depot est public). Toute intervention serveur doit etre compatible avec
  cette cohabitation : ne jamais toucher au pare-feu, ne jamais recharger nginx
  sans un `nginx -t` prealable, ne jamais ecraser un vhost existant. Une conf
  invalide rechargee ferait tomber **les deux** sites, pas seulement celui-ci.
- **Configuration** : `/opt/seo-engine/.env`, sur le serveur uniquement. Aucune
  cle applicative ne transite par GitHub ; les seuls secrets du depot sont
  l'acces SSH.
- **Retour arriere** : `IMAGE=ghcr.io/cnxsolutions/seo-engine
  IMAGE_TAG=sha-<precedent> docker compose -f docker-compose.prod.yml up -d
  seo-engine` depuis `/opt/seo-engine` (le compose exige les deux variables).
  Instantane, l'image est deja sur le disque. `seo-engine` seul : une version
  anterieure au L10b n'a pas d'image `indexer-…`.
- **Indexer** (`seo-engine-indexer`, L10b) : Chrome connecte au compte Google du
  proprietaire, pour « Demander l'indexation ». Aucun port publie. Se
  reconnecter a Google : `bash /opt/seo-engine/indexer-login.sh` sur le VPS
  (`docs/deploiement.md`). Une seule instance, comme l'application : deux
  Chrome sur le meme profil se bloquent.

---

## Interface

La DA est celle de CNX Solutions (site et films), detaillee dans `docs/design.md`.

- **Jetons uniquement** : couleurs, rayons, ombres, polices et mouvement viennent
  de `components/tokens.css`, dont les valeurs sont recopiees du theme CNX
  (`cnx-solutions/.../assets/css/theme.css`). Aucune valeur brute ailleurs.
- **Deux polices** : `--font-display` (Plus Jakarta Sans) pour titres, chiffres,
  boutons, onglets ; `--font-sans` (Inter) pour le texte courant.
- **Aucun style en ligne** (`style={{…}}`) : une classe de composant. Il n'en
  reste aucun depuis le L6f (675 au cadrage). Une valeur calculee (couleur d'un
  prop, longueur d'une barre) passe par une propriete CSS personnalisee
  (`style={cssVars({ '--x': … })}`), lue par la classe : c'est la seule forme de
  style en ligne admise. Le style des composants partages vit dans
  `components/ui.css`, celui d'un ecran dans le fichier `.css` de son dossier.
- **Jamais `window.confirm()`** : `components/ConfirmDialog.tsx`, qui garde le
  refus du serveur sous les yeux.
- **Une seule courbe de mouvement**, `var(--ease)`, ecrite dans
  `components/tokens.css` et nulle part ailleurs (hors boucles `linear`). Une
  liste qui doit entrer en sequence prend la classe `.stagger` ; jamais un
  tableau ni des tuiles de chiffres. Ces trois regles sont verifiees par
  `components/ui-rules.test.ts` : la CI echoue au premier ecart. **Jamais de jargon interne** dans un texte
  visible (nom de table, « gate », « slot »).
- Tout nouveau couple texte/fond se mesure (AA, 4,5:1) avant d'entrer dans les jetons.
- **L'accueil (`/dashboard`) dit ce qui se passe et ce qu'il y a a faire** (U2).
  Ses phrases, sa liste « A faire » et l'etape de chaque campagne viennent de
  `lib/home/state.ts`, fonctions pures ; le compteur du menu compte la meme
  liste. Un nouveau geste attendu de l'operateur s'ajoute la, nulle part
  ailleurs. Une lecture en echec **leve** (`lib/home/read.ts`) : une base
  illisible ne doit jamais s'afficher « Rien a faire ». Les chiffres de
  production tous sites confondus vivent dans `/dashboard/production`.
- **« Sujets » (`/sites/<id>/sujets`) est le premier onglet d'un site** (U3) :
  offre, recherche, choix, lancement et pages prevues sur un seul ecran. Les
  anciennes adresses (`/sites/<id>`, `strategie`, `mots-cles`,
  `/strategy/<id>/mots-cles`) y menent. Il dit ses phrases avec les fonctions de
  `lib/home`, celles de l'accueil. Chaque ecran refait s'ajoute a la liste
  `REWRITTEN` de `components/ui-rules.test.ts`, qui y refuse les mots du moteur
  (cycle, creneau, brief, SERP).
- **« Pages » (`/sites/<id>/pages`) est la seule liste des pages** (U4) : une
  ligne par page, jamais une par essai. Son etat, sa phrase et ses gestes
  viennent de `lib/pages/state.ts`, les raisons d'un refus de
  `lib/pages/refusal.ts` : un nouveau code du controle s'y traduit, sinon
  `refusal.test.ts` echoue. Le texte d'une page s'affiche par
  `lib/pages/reading.ts`, jamais en HTML brut. Annuler une page prevue ecarte
  aussi son sujet (`lib/pages/planned.ts`), sinon le plan suivant la ramene.
  Les anciennes adresses (`calendrier`, `publication`, `existing`) y menent.
- **« Résultats » (`/sites/<id>/resultats`) donne un verdict et une action par
  page** (U5). Le verdict est celui de `trackPage`, jamais recalcule ;
  `lib/results/state.ts` y ajoute ce que Google sait de la page
  (`lib/indexing/describe.ts`), parce que l'action en depend : une page que
  Google ne peut pas ouvrir n'a pas besoin de liens. Seules les pages visibles
  se jugent (`publish_live`). Toute periode finit au **dernier jour mesure par
  Google**, jamais aujourd'hui, sinon l'ecran et ses details ne donnent plus le
  meme chiffre. L'ancienne adresse `performances` y mene.
- **« Reglages » (`/sites/<id>/reglages`) porte tout ce qui se regle** (U6) :
  Google, acces, lecture du site, publication, acces client, suppression. Ses
  phrases viennent de fonctions pures, `lib/google/connection-state.ts` et
  `lib/sites/model.ts`. Ce qui n'a pas ete verifie se dit « Pas verifie » : la
  verification d'un WordPress garde ce que `diagnose()` a vraiment vu, la meme
  detection que la publication.
- **Un site a quatre onglets, et rien d'autre** (`components/site-tabs.ts`). La
  liste des sites, les campagnes et l'onglet « Demandes » n'existent plus :
  l'accueil dit ce qui manque a chaque site (`finishSite`, `lib/home/state.ts`)
  et `/demandes` est la seule file. **Retirer un ecran, c'est rediriger son
  adresse** : une ligne dans `app/(dashboard)/old-addresses.test.ts`.
- **Relire l'ecran apres un geste passe par `useScreenRefresh`**
  (`components/use-screen-refresh.ts`), pas par `router.refresh()` seul : avec
  le React de Next 16.1, l'ecran restait une fois sur deux sur l'ancienne liste
  jusqu'au clic suivant. A retirer avec une version de Next qui le corrige.

---

## Espace client

`/espace` est ouvert aux clients de CNX (connexion par code e-mail, Supabase
Auth). Une fuite d'un client vers un autre est LE risque du chantier :

- **Une seule porte vers les donnees** : `lib/client-space/scope.ts`, qui part
  de la session et jamais d'un identifiant envoye par le navigateur. Un site
  d'un autre client repond **404**, pas 403. Les lectures d'un site
  (`lib/client-space/overview.ts`) prennent le `ClientSiteDto` qu'elle rend,
  jamais un id : les helpers operateur (`select('*')`, prompts, types de page)
  ne servent pas cote client.
- **Trois controles, aucun ne suffit seul** : `proxy.ts` (une session existe),
  le layout `app/(espace)/espace/(membre)` (un membre non revoque, une session
  ouverte PAR UN CODE il y a moins de 30 jours et apres sa derniere revocation —
  le claim `amr` du jeton, jamais `last_login_at`), puis chaque route ou page
  (le site appartient a son client).
- Les limites de debit (`lib/rate-limit.ts`) sont bornees en memoire et
  listent l'IP AVANT l'adresse : un limiteur ne doit pas devenir l'attaque, le
  meme processus fait tourner le planificateur.
- **Jamais `select('*')`** sur `sites` cote client : DTO a colonnes nommees
  (`lib/client-space/dto.ts`), sans secret, teste.
- La cle **publique** ne sert qu'a Supabase Auth (`auth-client.ts`) ; toute
  donnee passe par la cle de service, cote serveur. Le navigateur ne recoit
  aucune cle. Sans `NEXT_PUBLIC_SUPABASE_ANON_KEY`, l'espace repond 503.
- Chaque nouvelle route `/api/espace` arrive avec son test d'isolation contre
  le Supabase local (`db/client-space.db.test.ts`). Seule exception sans
  session, avec la connexion : la desinscription des e-mails
  (`/espace/desinscription/[jeton]`, `/api/espace/desinscription/[jeton]`),
  dont le jeton n'ouvre que le reglage de son membre (`db/email-outbox.db.test.ts`).
- L'e-mail de code a une seule source, `supabase/templates/code-connexion.html`,
  servie en local et collee telle quelle dans le projet heberge (modele « Magic
  Link »).

---

## Prospection (leads)

Le demarchage automatique des entreprises qui se creent (`docs/cadrage-leads.md`,
lots P0 a P7) est un module du moteur : meme code, meme conteneur, meme base,
servi aussi sur **leads.cnx-solutions.fr** (`docs/deploiement.md` § 9).

- **`proxy.ts` aiguille par le nom** (`lib/leads/gate.ts`) : sur leads.<domaine>,
  `/` mene a `/leads`, derriere le secret. Seuls trois chemins a jeton s'ouvrent
  sans lui, et seulement sur ce nom : `/a/<jeton>`, `/desinscription/<jeton>`,
  `/api/leads/desinscription/<jeton>` ; plus `/confidentialite`, la politique
  des prospects, et `/api/leads/brevo`, le webhook de Brevo, ferme par son
  propre secret (Parametres > Envoi de la prospection) et limite a 120 appels
  par minute et par IP. Toute nouvelle page publique s'ajoute a la regle **et** a
  `proxy.test.ts`, avec un chemin voisin qui doit rester ferme. Ces pages
  partent avec une CSP a nonce tire par requete (Next le lit dans l'en-tete de
  la requete), sans referent ni indexation, comptees par IP ; elles sont donc
  rendues a la demande (`force-dynamic`), jamais statiques : une page
  prerendue n'aurait pas le nonce.
- **La collecte** (P1, `lib/leads/collect.ts`) tourne chaque jour a 11 h : elle lit
  dans Sirene les entreprises traitees la veille, les passe aux regles d'entree
  (`src/core/domain/leads/intake.ts`) et ne garde que celles-la. Rien ne tourne
  sans la case « Collecte en service » ET la cle Sirene de Parametres >
  Prospection : c'est l'interrupteur. Quota Sirene : 30 requetes par minute.
  Juste apres, un departement de **cabinets comptables deja installes** (P9e,
  `lib/leads/collect-established.ts`), dans l'ordre de la liste de Parametres >
  Prospection : vide, aucun.
- **Les domaines** (P2, `lib/leads/collect-domains.ts`) suivent, dans le meme
  passage : la liste AFNIC des .fr de la veille, et les domaines que le nom de
  chaque entreprise gardee suggere, tous verifies dans le DNS. Un domaine
  candidat n'est rien tant que son site n'a pas ete lu : le SIREN prouve, le nom
  avec l'adresse du siege n'est qu'un indice, le nom seul ne dit rien (R5, P8b).
- **La qualification** (P3, `lib/leads/qualify.ts`) tourne chaque nuit a 1 h 30,
  sous le meme interrupteur : elle lit les sites trouves (`CNXBot`, robots.txt
  respecte, accueil et trois pages au plus, toujours par la garde reseau), les
  classe, puis ecrit **un prospect par entreprise** (`leads`) : domaine retenu,
  preuve ou indice, adresse publiee et sa page, score, fenetre de contact (R6).
  **La revue** (P3c, `lib/leads/review.ts`), a 11 h apres les domaines, reprend
  a J+30 puis a J+60 les entreprises toujours sans site : la regle des
  echeances vit dans la fonction SQL `lead_reviews_due` (036), nulle part
  ailleurs. Un domaine reste a la premiere entreprise qui l'a eu : seule une
  preuve par le SIREN le reprend.
  Une lecture qui peut depasser 1 000 lignes passe par `readPaged`
  (`lib/leads/paged.ts`) : l'API de Supabase coupe en silence au-dela.
- **Le mini-audit** (P4, `lib/leads/audits.ts`) suit la qualification, la meme
  nuit : chaque prospect joignable (une adresse, une fenetre pas passee) recoit
  l'audit de son site, FIGE dans `lead_audits` avec deux jetons de 256 bits (la
  page, la desinscription), qui ne changent jamais. La page `/a/<jeton>` montre
  cet audit, jamais un nouveau crawl. L'e-mail (`lib/leads/email.ts`) refuse de
  se rendre sans ses trois mentions (R8) ; une desinscription met l'empreinte
  de l'adresse et le SIREN sur la liste d'opposition et efface l'adresse sur-le-
  champ (`lib/leads/audit-pages.ts`, seule porte des pages publiques vers la base).
  Depuis P9b (052), il porte aussi la place du prospect sur Google Maps, son
  premier concurrent et le test PageSpeed des deux sites (cle dans Parametres,
  facultative) : `comparison.ts` dit ce qui est un ecart, et une enseigne qui
  est le nom d'une personne ne se montre jamais (`person-name.ts`).
  **Pas d'ecart prouve, pas d'e-mail** (P9c, 053) : `emailGaps` compte ce qu'un
  e-mail peut citer, l'audit garde ce nombre (`lead_audits.gaps`), et la nuit ne
  prepare que sur un nombre positif. La signature (prenom, telephone) se saisit
  dans Parametres > Envoi de la prospection, jamais dans le code : sans elle,
  aucun e-mail ne se rend.
  **Un site en preparation** (P10, `siteState`, `src/core/domain/leads/launch.ts`)
  a son propre e-mail et sa propre page : sa page d'attente se cite, ne se
  reproche pas, et l'offre est d'etre trouve des l'ouverture, plus l'outil de son
  metier d'apres le code NAF. Il est a lui seul une raison d'ecrire
  (`reasonsToWrite`) ; ses textes vivent dans `lib/leads/launch-text.ts`, et ce que
  tout e-mail doit porter dans `lib/leads/email-outgoing.ts`.
  **Le nombre de clients** (P9d, 054, `src/core/domain/leads/demand.ts`) :
  recherches par mois x clics x appels, le calcul toujours affiche avec le
  resultat. Sans volume donne par Google, pas de nombre : jamais une valeur
  devinee. Les volumes passent par la file et le cache des campagnes
  (`lib/leads/volumes.ts`), une recherche par jour au plus.
- **L'envoi** (P5, `lib/leads/send.ts`, `lib/leads/messages.ts`) : la nuit, a
  1 h 30, la fonction SQL `lead_prepare_messages` (038) met dans
  `lead_messages` le premier e-mail de chaque prospect audite et joignable, et
  la relance a J+6 d'un premier e-mail sans suite. **Rien ne part sans un clic
  « Valider »** dans `/leads/envois`, relance comprise (ou un segment que
  l'operateur a passe en automatique, P6) : la validation fige le rendu. Les
  jours ouvres (ni week-end ni jour ferie legal,
  `src/core/domain/leads/holidays.ts`), de 9 h a 18 h, toutes les 10 min, un
  passage envoie une part du plafond du jour (R10 : 20 la premiere semaine, 30, 40, puis 50,
  comptes depuis le premier envoi), en relisant R1 juste avant. Un message ne
  part qu'une fois : `sending` est pris avant l'envoi, et un message reste en
  `sending` plus de 15 min passe `failed`, jamais renvoye. Rien ne part sans
  l'interrupteur, le SMTP de Parametres > Envoi de la prospection (une cle
  Brevo a part), le secret du webhook, et sans pause ouverte. Brevo signale
  rebonds, plaintes et desinscriptions (`lib/leads/brevo-events.ts`) : une
  plainte vaut opposition, et la pause s'ouvre seule au-dela de 3 % de rebonds
  ou de 0,1 % de plaintes sur 30 jours (`lead_sending_pauses`). Seul un geste
  dans la console la leve.
- **Le tri** (P9f, `lib/leads/reading.ts`) : chaque matin a 6 h, un modele lit ce
  que vend chaque prospect trouve dans la nuit, et a qui. Rien ne compte que le
  site ne dise vraiment (`src/core/domain/leads/standing.ts`, `shop.ts`). Trois
  files en sortent, dans une seule fonction SQL (`lead_standings_queue`, 056).
- **Les boutiques en ligne** (P9f, `lib/leads/shops.ts`) se cherchent juste apres
  sur Google, par SerpApi, **jamais par le Chrome du serveur**, dix par jour au
  plus. Les pages des clients passent d'abord : `searchReserve` garde ce qu'il
  leur faut jusqu'au renouvellement du quota. Le concurrent est la premiere
  boutique specialisee ; une grande enseigne, une place de marche ou la marque ne
  l'est jamais, quoi que dise le modele (`listedKind`). « Google ne montre aucune
  page » ne se dit que si Google l'a repondu : `readFirstPage` separe le vide de
  la panne, `fetchSerp` non. La nuit suivante, son audit se refait avec la boutique
  d'en face (F2, 057) : `shop-comparison.ts` dit ce qui est un ecart, `shelf.ts` si une
  page est donnee au produit, et l'e-mail a son propre gabarit (`email-shop.ts`, textes
  dans `shop-text.ts`). **Le nombre de produits se montre, il ne suffit jamais a
  ecrire**, et « pas de page » ne se dit que d'un plan du site lu en entier.
- **La place sur Google Maps** (P9a, `lib/leads/standings.ts`) : en semaine a
  13 h 20 et 18 h 10, cinq prospects a la fois, les experts-comptables d'abord,
  parmi ceux que le tri a dits d'une ville. Le Chrome du serveur, sans
  compte, cherche « metier ville ». Une fiche est au prospect par son site ou
  son telephone, jamais par son nom ; « absent » ne se dit que si tout le
  prouve. **Google Maps ne sert jamais a trouver une entreprise ni une adresse**
  (`docs/leads-rgpd.md` § 2). Le resultat s'affiche dans `/leads/envois` ;
  aucun e-mail n'en sort.
- **Le suivi** (P6, `lib/leads/tracking.ts`, `/leads/suivi`) : tous les chiffres
  viennent de `lead_company_facts` (039), une ligne par entreprise, comptes en
  base. Les regroupements (activite par division NAF, region Insee du
  departement) vivent en SQL seulement, leurs libelles dans
  `lib/leads/labels.ts`. Un **segment** (activite x region) que l'operateur
  passe en automatique — au moins 20 envois en 90 jours, aucune plainte,
  3 % de rebonds au plus — valide a chaque passe d'envoi ses e-mails prets,
  **seulement ceux des prospects prouves par leur SIREN** (R5), toujours sous
  les plafonds, la pause et l'interrupteur ; une plainte, ou des rebonds
  au-dela de 3 %, le repassent en manuel aussitot. « Devenu client » et « A
  refuse » sont des suites de l'e-mail envoye, comme « A repondu » ; « Devenu
  client » ouvre `/sites/new` pre-rempli. **La purge** (`lead_purge`) efface
  chaque nuit a 1 h 30, interrupteur coupe ou non, les entreprises sans contact
  depuis trois ans (message, suite, ouverture de l'audit, desinscription) ;
  les clients restent.
- **Quatre onglets** (P9h, `components/leads/leads-tabs.ts`) : vue d'ensemble, audits,
  e-mails, suivi. **Un audit se voit sans son e-mail** (`/leads/audits`,
  `lib/leads/audit-list.ts`) : la plupart n'en ont pas, et la ligne dit pourquoi.
  Tout lien qui ouvre un ecran lent porte `LinkPending` (`components/LinkPending.tsx`) :
  un clic sans effet visible est refait, et la base lit alors deux fois.
- **La garde reseau** (R12, `src/adapters/infrastructure/http/guarded-fetch.ts`) :
  toute lecture d'un site qu'on n'a pas choisi passe par `guardedFetch`, **jamais**
  par `fetch`. Elle refuse les adresses internes au moment meme de la connexion
  (un nom dont une seule adresse est interne est refuse en entier), reverifie
  chaque redirection, n'accepte que http(s) sur 80 et 443, et plafonne duree et
  taille. Le `crawler.ts` du moteur passe aussi par elle depuis P4 (AUD-1) :
  concurrents d'une SERP, sites clients et prospects.
- **Une lecture que la base refuse n'arrete jamais la nuit** (`saveReadings`) : le
  lot se coupe en deux jusqu'a la lecture fautive, gardee comme lue et vide. Le
  30/12/2026, une seule adresse trop longue bloquait tous les sites suivants.
- **La liste d'opposition** (`lead_suppressions`, `lib/leads/suppressions.ts`) est
  lue avant toute collecte et juste avant tout envoi. Elle ne garde que
  l'empreinte d'une adresse ou un SIREN, et ne se purge jamais.
- **Aucune adresse de prospect dans un journal**, une PR ou une capture :
  l'identifiant du prospect seulement.
- **Tables `lead_*`** : RLS sans politique, puis `REVOKE ALL … FROM anon,
  authenticated` dans la meme migration (TRUNCATE compris), prouve par un
  `*.db.test.ts`. Chaque lot cree ses tables, dans sa migration.
- **Ne se coupent jamais** : exclusions (R1), mentions du premier e-mail (R8),
  garde reseau du crawler avant tout domaine inconnu (R12), echappement de tout
  texte lu sur un site tiers (R13), desinscription definitive, plafonds, pause et
  interrupteur. Aucun e-mail reel sans validation dans la file : celle de
  l'operateur, ou celle d'un segment qu'il a passe en automatique.
- Conformite : `docs/leads-rgpd.md` (registre, interet legitime, mentions).

---

## Recherche de mots-cles

Une page part d'un sujet que des gens cherchent, jamais d'un mot-cle devine. La
chaine (M3 a M6) vit dans `lib/keywords/` et `src/core/domain/keywords/` ; les
reglages du planificateur Google Ads sont au § 8.6 de `docs/deploiement.md`.

- **Une recherche** (`campaign-research.ts`) se demande depuis l'onglet
  « Sujets » du site et exige une fiche offre validee. Ses passages
  attendent dans `keyword_research_runs` (six par jour pour TOUT l'outil : le
  passage est la ressource rare, une graine deja demandee depuis moins de 30
  jours est relue) ; toutes les 5 min, la tache `keywordSubjects` range en
  sujets celles dont tous les passages ont repondu.
- **Les heures des passages vivent dans `PLANNER_PASSES`** (`queue.ts`), et nulle
  part ailleurs : le planificateur les suit, l'ecran en tire la place et la
  date prevue de chaque campagne. Un passage **sans reponse** est redemande une
  fois, a sa place (une ligne `pending` dont `outcome` vaut `failed` est a son
  second essai) ; ensuite seul le bouton « Relancer » le remet en file. Une
  demande de connexion ou une verification de Google ne se rejoue jamais seule.
- **Le modele juge, le code tient la forme** : il repond a deux questions
  separees (`grouping.ts`), d'abord chaque recherche seule, gardee ou ecartee,
  par paquets de 60, puis le regroupement de celles qui restent. Il repond par
  le **texte** de la recherche, jamais par un numero : un petit modele se
  decale dans ses numeros, et un texte inconnu s'ignore. C'est **Claude Sonnet**
  qui trie, pas le petit modele des taches de fond : aux memes questions, Haiku
  4.5 gardait « Paiements » et « Tresorerie » (24/12). Villes, fusions, mot-cle
  principal, couverture et score sont du code pur, teste (`subjects.ts`).
- **Un volume inconnu n'est pas zero**, et les impressions Search Console sont
  un plancher : elles prouvent une demande, jamais son absence.
- **Les decisions passent par les fonctions SQL** de la migration 044
  (`keyword_decide_subjects`, `keyword_merge_subjects`,
  `keyword_store_research`) : ce sont elles qui gardent les choix de
  l'operateur d'une recherche a l'autre et qui tiennent « un mot-cle, une
  campagne par site ». Aucun `update` direct sur ces tables. Un sujet valide,
  ecarte ou fusionne (`merged`) garde tous ses mots-cles ; pendant un
  rangement, elles refusent (55006) : une decision prise a ce moment-la serait
  ecrasee.
- **Le calendrier part des sujets valides** (`lib/planning/brief-plan.ts`, M5b),
  du meilleur score au moins bon ; les demandes des clients passent avant, un
  tiers des jours au plus. Le code fixe le mot-cle, la ville, l'intention et la
  longueur ; le modele n'ecrit que le titre, l'adresse et le plan de la page.
  **File vide : aucun plan**, et le cycle termine reste en place ; aucun sujet
  n'est invente. Un creneau porte `subject_id`, et l'etat du sujet suit son
  creneau par declencheur (047) : aucun chemin d'ecriture n'a a y penser. Une
  page ne se lance plus a la main : elle a toujours un creneau.
- **Lancer, mettre en pause, reprendre** passe par
  `lib/scheduler/campaign-writing.ts` (`/api/campaigns/<id>/writing`, U3), jamais
  par un `update` de `is_active` : lancer replanifie tous les sujets choisis a
  partir du lendemain, et la campagne n'est rendue active qu'une fois l'ancien
  plan retire. Une campagne reprise n'envoie donc ni pages en retard, ni pages
  que personne n'a choisies (`db/writing.db.test.ts`).
- **Chaque sujet se mesure par sa page** (M6, 048) : `generations.subject_id` est
  pose par declencheur et survit au creneau, donc un refus se compte aussi. Une
  adresse de Search Console se rapproche d'une adresse publiee par
  `page_address_key` (SQL) et `normalizePageUrl` (code) : **la meme regle, deux
  ecritures, comparees par `db/subject-results.db.test.ts`** ; modifier l'une,
  c'est modifier l'autre. Le verdict vient de `trackPage` (`lib/google/tracking.ts`)
  pour les « Pages en ligne » de l'onglet « Sujets » comme pour « Résultats » : aucun second bareme.
- **La recherche d'une campagne active se refait seule apres 30 jours**
  (`refreshOldestResearch`, 10 h 50, une campagne par jour au plus). La premiere
  se lance toujours a la main.
- **Les questions de Google sont triees avant la redaction**
  (`lib/serp/question-filter.ts`, M5) : un appel court ecarte celles qui ne
  concernent ni la page ni l'offre ; sans reponse du modele, toutes restent. La
  page de resultats de Bing n'est lue que si Google n'a pas repondu : elle
  coutait la moitie du quota SerpApi pour rien.
- **Le rangement tourne dans le processus qui sert les pages** : ce qui compare
  des mots-cles par milliers lit chaque texte une fois (`keywordMatcher`,
  `titleClaims`, `coverageReader`), jamais `keywordsAreEquivalent` dans une
  boucle.

---

## Fiches Google

Les fiches d'etablissement se lisent par le **Chrome du serveur**, comme
« Demander l'indexation » et le planificateur Google Ads : **aucune API Google**
(decision du 26/12, `docs/cadrage-fiches-google.md`).

- **Le conteneur `indexer` lit, l'application decide.** Une action par geste
  (`/profiles`, `/profile-reading`, `/posts`, `/post-publish`…), sous le meme verrou que les autres : une
  action attend Chrome une minute, puis repond 409, et rien n'est compte comme un
  essai. Les mots attendus sur les ecrans de Google vivent dans
  `indexer/src/profile-screen.ts` (fonctions pures) : un ecran inconnu est un
  echec, jamais un zero.
- **La meme session que l'indexation** : une demande de connexion ou une
  verification de Google bloque tout (`index_request_session`), et rien ne se
  rejoue seul.
- **Une fiche, un site** : `gbp_link_profile` (049) tient la regle. Une lecture
  s'enregistre entiere (`gbp_store_reading`), une fois par semaine a partir du
  mardi (`isDueThisWeek`, tache `profiles`, 9 h) ; un jour manque se rattrape le
  lendemain. Ce que Google n'a pas montre reste **vide**, jamais zero.
- **Les avis portent des noms de personnes** : jamais dans un journal, une PR,
  un test ou une capture. Ils s'effacent avec le site.
- **Sa place sur Google Maps** (F2) se lit par un **Chrome neuf, deconnecte**,
  jete apres chaque passage : le rang est celui que voit un client, depuis le
  centre de la ville. Une fiche se reconnait a son numero (`feature`), jamais a
  son nom ; une publicite n'est pas un rang. Une liste qui n'a pas pu etre lue
  (`unreadable`) n'est ni une absence ni une place perdue.
- **Dix mots-cles suivis par fiche au plus** (`local_track_keywords`, 049),
  proposes service par service a partir de tout ce que l'outil a lu du site
  (`lib/gbp/keyword-proposals.ts`), choisis par l'operateur, sans nom de ville.
  La mesure part a 16 h (tache `maps`), une fois par semaine a partir du mardi,
  deux mots-cles par appel pour rendre Chrome dans la minute. Une verification
  de Google arrete tout jusqu'au mardi suivant.
- **Les posts** (F3, `lib/gbp/posting.ts`) s'ecrivent et partent a 9 h 30 et
  16 h 45 (tache `posts`, heures dans `POSTING_PASSES`), selon le rythme de la
  fiche : aucun, relu, ou automatique (`gbp_profiles.posting`). Le code choisit
  le sujet et la page (`planPost`), le modele n'ecrit que le texte, et
  `postProblems` refuse ce qu'un post ne doit pas dire (prix, note, numero,
  citation, redite) ; deux essais, puis rien n'est garde.
- **Un post ne part jamais deux fois** (R5). `claimSending` le prend en base
  avant d'ouvrir Chrome, la liste de Google est lue avant le formulaire, et le
  bouton n'est clique qu'une fois. Sans reponse claire, il reste `incertain` :
  seule la liste, relue, dit s'il est en ligne. **Un seul post ouvert par fiche**
  (`openPost`) : tant qu'il n'est pas regle, rien d'autre ne s'ecrit. Deux par
  semaine au plus.
- **L'accueil rappelle trois choses par fiche** (F4, `watchProfile` de
  `lib/home/state.ts`) : un avis de 3 etoiles ou moins sans reponse, un post a
  relire ou arrete, une place perdue sur Maps (`setbackOf` : sortie des trois
  premiers, ou cinq places). « Ne pas repondre » met un avis de cote
  (`set_aside_at`) sans rien changer chez Google. Un post qui part ou se regle
  seul ne se rappelle pas.
- Les phrases viennent de `lib/gbp/state.ts`, `lib/gbp/maps-state.ts` et
  `lib/gbp/posts-state.ts`. Une fiche lue ainsi ne donne ni telephone ni adresse : `lib/google/context.ts`
  n'en dit rien au redacteur, qui les inventerait.

---

## Parametres de l'outil

L'ecran `/parametres` (L8) remplace, groupe par groupe, des variables du `.env`
du serveur : e-mails, cles OpenAI, Anthropic et SerpApi, identifiants Google.
Les valeurs sont chiffrees en base (`app_settings`, AES-256-GCM) avec
`SETTINGS_ENCRYPTION_KEY`, qui ne quitte pas le serveur.

- **Lire une de ces valeurs passe par `lib/settings/values.ts`**, jamais par
  `process.env` : sinon un reglage change a l'ecran est ignore. Le cache (une
  minute, vide a l'enregistrement) vit sur `globalThis`, pour que le
  planificateur et les routes, charges dans deux graphes de modules, le
  partagent.
- **Un groupe vient entier d'un seul cote**, l'ecran ou le serveur, jamais d'un
  melange ; **un secret ne part que vers la destination pour laquelle il a ete
  saisi** (`prepareSave`, `src/core/domain/settings/groups.ts`). Un champ qui
  dit OU part un secret (un serveur, un client) porte `destination: true`.
- **Aucun secret vers le navigateur ni dans un journal** : l'ecran recoit
  `describeGroup`, le journal dit « enregistre », jamais une valeur.
- **Une tache de fond** (analyse, plan, verdict d'une demande, optimisation)
  **et la redaction d'une page** appellent `generateJson` avec `standIn: true` :
  quand OpenAI ne peut pas repondre (cle absente, refusee, credit epuise),
  Claude prend le relais (L9, et IA-4 pour la redaction, decision du 01/12).
  Une page ecrite ainsi le dit : `generations.ai_model` porte le Claude qui l'a
  redigee, pas le modele de la campagne. Une limite de debit passagere reste une
  erreur a reessayer.
- Restent sur le serveur : l'acces a la base, `APP_ACCESS_SECRET`,
  `SETTINGS_ENCRYPTION_KEY`, `APP_PUBLIC_URL`, `INDEXNOW_KEY`,
  `GOOGLE_REDIRECT_URI`.

---

## Pieges connus

- **`npm run typecheck` echoue en local mais passe en CI** : un `.next` perime
  apres un changement de branche. Les erreurs pointent des fichiers **generes**
  (`.next/types/validator.ts`), pas ton code. `rm -rf .next`.
- **`npm run dev` sert un CSS d'une autre branche** apres un `git stash` ou un
  changement de branche pendant qu'il tourne : le cache de Turbopack garde
  l'ancien `globals.css` (les jetons, eux, sont a jour), meme apres un
  redemarrage. Arreter le serveur, `rm -rf .next`, relancer.
- **`output: 'standalone'` est conditionnel** (`BUILD_STANDALONE=1`), et c'est
  voulu : le tracage ne peut pas s'achever sur Windows (Turbopack emet des
  chunks nommes `[externals]_node:fs_<hash>._.js`, NTFS interdit le `:`). Seul
  le Dockerfile, sur Linux, demande la sortie complete.
- **Secrets poses depuis PowerShell** : un pipe PowerShell reecrit tout en CRLF.
  Le workflow retire les `\r` et valide la cle, mais en cas de doute poser le
  secret depuis Git Bash ou WSL.
- **Cache GitHub Actions cloisonne par branche** : `main` ne lit pas le cache
  cree sur une branche de PR. Le premier build apres un merge repart de zero.
- **Vitest echoue en bloc sous Git Bash** quand le chemin courant commence par
  un lecteur en minuscule (`c:/laragon/...`) : les 122 fichiers tombent avec
  « Cannot read properties of undefined (reading 'config') », zero test lance.
  Ce n'est pas le code : lancer `npm test` depuis PowerShell, ou `cd /C/laragon/...`.

- **Les e-mails des demandes partent aussi en local, vers Mailpit seulement.**
  Toutes les 2 min, `npm run dev` envoie ce que la file `email_outbox` attend
  (declencheur de la migration 027 sur chaque changement de statut d'une
  demande) au SMTP de Mailpit, `127.0.0.1:54325` ; on les lit sur
  http://127.0.0.1:54324. Hors production, `lib/email/config.ts` refuse tout
  autre SMTP, qu'il vienne de `.env.local` ou de l'ecran Parametres : ne jamais
  y mettre celui du site CNX. Le
  planificateur charge ses modules au demarrage : apres une modification de
  `lib/email`, redemarrer `npm run dev` pour qu'un envoi la prenne.

- **La tache des demandes consulte le modele, en local aussi.** Toutes les
  2 min, `npm run dev` analyse les demandes `received` de la base locale ; une
  demande que les mesures ne reglent pas part au modele avec la cle OpenAI de
  `.env.local` (quelques centaines de jetons). Sans credit ou sans cle OpenAI,
  Claude prend le relais si `.env.local` (ou Parametres) a une cle Anthropic
  (L9) ; sans aucune des deux, la demande passe « A l'etude chez CNX »
  (`OPINION_UNAVAILABLE`) : c'est voulu, pas une panne du code.

- **Horloge de Docker Desktop** : la machine virtuelle a quelques dixiemes de
  seconde d'avance sur Windows. Un test qui compare l'heure de connexion de
  Supabase Auth (a la seconde) a une borne posee par Node garde au moins deux
  secondes de marge (`db/client-space.db.test.ts`).

- **Supabase CLI : `[auth.email] enable_signup` reste a `true`** dans
  `supabase/config.toml`. Pour la CLI, ce drapeau allume le fournisseur e-mail
  lui-meme : a `false`, plus aucun code ne part (« Email logins are
  disabled »). L'inscription libre se coupe par `[auth] enable_signup`.

---

## Ou lire la suite

| Sujet | Fichier |
|---|---|
| Produit, architecture, verifier que le cron tourne | [`README.md`](README.md) |
| Chantier en cours : espace client, demandes de mots-cles, refonte UI/UX (lots, regles, decisions) | [`docs/cadrage.md`](docs/cadrage.md) |
| Prospection : lots P0 a P7, regles, decisions, risques | [`docs/cadrage-leads.md`](docs/cadrage-leads.md) |
| Prospection : registre, interet legitime, mentions du premier e-mail | [`docs/leads-rgpd.md`](docs/leads-rgpd.md) |
| DA CNX appliquee a l'outil : jetons, typo, composants, ecrans | [`docs/design.md`](docs/design.md) |
| Deploiement : mise en place, quotidien, rollback, diagnostic | [`docs/deploiement.md`](docs/deploiement.md) |
| Migrations et baseline | [`db/README.md`](db/README.md) |
| Fiches Google et place sur Maps : lots F1 a F4, regles, decisions | [`docs/cadrage-fiches-google.md`](docs/cadrage-fiches-google.md) |

Les fichiers d'infrastructure (`Dockerfile`, `docker-compose.prod.yml`,
`deploy/*.sh`, `.github/workflows/*`) portent leur raisonnement en commentaire :
les lire avant de les modifier, les contraintes y sont expliquees.
