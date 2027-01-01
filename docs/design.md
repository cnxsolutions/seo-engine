# SEO Engine — design : la DA de CNX Solutions appliquée à l'outil

Compagnon de [cadrage.md](cadrage.md) (lots UX-1 à UX-12, écrans ESP et KW). Toute valeur ici est **recopiée** de
la source ; en cas d'écart, la source gagne :

| Source | Ce qu'on y prend |
|---|---|
| `cnx-solutions/brand/README.md` | logo, couleurs de marque, typographie, ton |
| `cnx-solutions/wp-content/themes/cnx-solutions/assets/css/theme.css` (§ 1 Jetons, § 5 Boutons, § 6 Badges, § 7 Cartes) | valeurs exactes et mesurées : contrastes, rayons, ombres, courbe de mouvement |
| `cnx-videos/film-presentation/SPEC.md` et `assets/cnx.css` | les deux registres JOUR / HÉROS, le fil, les règles de mouvement, la liste des interdits |
| `cnx-solutions/.../assets/img/captures/cnx-seo-engine-…` | l'écran actuel du moteur, tel qu'il est montré publiquement |

---

## 1. Ce que l'outil doit dire

Le moteur apparaît déjà dans le film de présentation et sur le site de CNX (« Les vrais écrans de CNX SEO
Engine »). Aujourd'hui, il ne ressemble pas à CNX : palette beige chaude, Inter seule, petits rayons, éclair
générique et sous-titre « AI Content Platform ». Le client qui passe du site CNX à son espace doit sentir qu'il
est **chez le même prestataire**.

Deux registres, empruntés aux films, et rien d'autre :

- **JOUR** — la surface de travail, partout : fond `#f4f5f7`, cartes blanches, filet `#e8eaef`, encre `#08090d`.
  C'est 95 % de l'interface.
- **HÉROS** — le fond marine du site, réservé aux moments qui comptent : écran de connexion, bandeau d'accueil du
  client, en-tête compact d'un site côté opérateur, état vide « première demande ». Jamais derrière un tableau
  de données.

Un seul accent, le **dégradé de marque** (`#0b6cf9 → #5b3df5`), porté par **le fil** (§ 6) et par l'action
principale d'un écran. Une couleur d'accent ne décore pas : elle désigne ce qui se clique ou ce qui avance.

## 2. Avant / après

| | Aujourd'hui (`components/tokens.css`) | Cible CNX |
|---|---|---|
| Fond de page | `#f4f4f1` beige | `#f4f5f7` gris froid |
| Rail | `#edece7` | `#ffffff` + filet `#e8eaef` |
| Carte | `#fcfcfb` | `#ffffff`, filet `#e8eaef` |
| Encre | `#0b0b0b` | `#08090d` |
| Texte courant | `#52514e` / `#6f6d67` | `#2b2f3a` / `#687080` |
| Accent | `#1c5cab` | `#0b6cf9` (survol et petit texte : `#0059e0`) |
| Polices | Inter | **Plus Jakarta Sans** (titres, chiffres, boutons) + Inter (texte) |
| Rayons | 4 → 14 px | 8 → 28 px, boutons et badges en pilule |
| Boutons | rectangles | pilules qui s'allongent au survol |
| Marque | éclair, « SEO Engine · AI Content Platform » | symbole CNX, « CNX SEO Engine » |

## 3. Couleurs — les nouvelles valeurs des jetons existants

On garde **les noms** de `components/tokens.css` et leurs alias de compatibilité : les composants n'ont rien à
changer au L0, seules les valeurs bougent. Contrastes : ceux mesurés par le thème CNX.

| Jeton | Valeur | Origine CNX | Note |
|---|---|---|---|
| `--surface-page` | `#f4f5f7` | `--cnx-surface-2` | |
| `--surface-rail` | `#ffffff` | `--cnx-surface` | séparé par `--line` |
| `--surface-card` · `--surface-raised` | `#ffffff` | `--cnx-surface` | |
| `--surface-inset` | `#f4f5f7` | `--cnx-surface-2` | champ, zone en retrait dans une carte |
| `--surface-hover` | `#fafafb` | `--cnx-surface-3` | |
| `--ink-primary` | `#08090d` | `--cnx-ink` | |
| `--ink-secondary` | `#2b2f3a` | `--cnx-ink-soft` | |
| `--ink-muted` | `#687080` | `--cnx-body` | 4,98:1 sur blanc, 4,56:1 sur `#f4f5f7` |
| `--ink-faint` | `#98a0b0` | `--cnx-muted` | **décor seulement** (2,6:1) : filets, pictos, jamais du texte |
| `--line` · `--line-strong` | `#e8eaef` · `#d9dce4` | `--cnx-line` · `--cnx-line-strong` | |
| `--accent` | `#0b6cf9` | `--cnx-accent` | blanc dessus : 4,64:1 |
| `--accent-hover` · `--accent-text` | `#0059e0` | `--cnx-accent-hover` | petit texte d'accent sur fond pâle (5,3:1) |
| `--accent-wash` · `--accent-wash-strong` | `rgba(11,108,249,.09)` · `.16` | `--cnx-accent-soft(-2)` | |
| `--accent-ring` | `rgba(11,108,249,.32)` | — | anneau de focus, à mesurer au L0 |
| **nouveau** `--brand-grad` | `linear-gradient(135deg,#0b6cf9 0%,#5b3df5 100%)` | `--cnx-accent-grad` | le fil, l'action principale |
| **nouveau** `--hero-1…4` | `#0d1440` · `#16266f` · `#0b4da2` · `#2f7ef0` | `--cnx-hero-*` | registre HÉROS |

Le fond HÉROS se compose comme sur le site et dans les films :
`radial-gradient(120% 90% at 20% 20%, #16266f 0%, #0d1440 60%), linear-gradient(140deg, #0d1440 0%, #0b4da2 100%)`,
avec une tache `#2f7ef0` diffuse. Sur ce fond : texte blanc, badges « verre » du site (`rgba(255,255,255,.14)`,
filet `.2`).

**Statuts** (bon, attention, sérieux, critique) : on garde les quatre teintes validées, toujours accompagnées
d'une icône ou d'un libellé ; le vert passe à `#12a150` (celui des films) si le validateur le confirme contre les
nouvelles surfaces. **Séries de graphiques** : la série 1 est `#0b6cf9`, la série 7 `#6d4aff` (le violet SAP
de la marque), depuis le L6g (UX-11). La palette entière a repassé le validateur dataviz sur la surface des cartes
(`#ffffff`) : bande de luminosité et chroma conformes pour les huit, pire paire voisine ΔE 9,1 sous daltonisme
(cible 8), 19,6 en vision normale (plancher 15). L'aqua, le jaune et le magenta restent sous 3:1 contre le blanc :
chaque graphique garde donc son tableau jumeau (« Voir le tableau »), qui est la condition de leur emploi. La rampe
séquentielle (`--ramp-1…5`) passe ses propres contrôles et ne change pas. Une couleur de série n'est jamais une
couleur de statut, et inversement.

## 4. Typographie

Deux familles, comme le site : **Plus Jakarta Sans** pour tout ce qui se lit d'un coup d'œil (titres, chiffres,
boutons, onglets), **Inter** pour tout ce qui se lit ligne à ligne. Les deux par `next/font/google`
(auto-hébergées, pas de saut de mise en page), publiées en `--font-display` et `--font-sans`.

Un outil est plus dense qu'un site : on garde l'échelle de l'outil, pas les tailles d'affiche du site.

| Rôle | Famille | Graisse | Taille | Interlettrage |
|---|---|---|---|---|
| Titre de page | Jakarta | 700 | 28 px (client mobile : 26) | −0,03 em |
| Titre de section | Jakarta | 700 | 20 px | −0,02 em |
| Titre de carte | Jakarta | 600 | 16 px | −0,01 em |
| Chiffre de tuile | Jakarta | 700 | 32 px, chiffres tabulaires | −0,02 em |
| Chiffre héros (un par vue) | Jakarta | 800 | 48 px | −0,035 em |
| Surtitre | Inter | 700 | 11 px, capitales | +0,14 em, couleur `--accent-text` |
| Texte opérateur | Inter | 400 | 14 px | −0,011 em |
| Texte client | Inter | 400 | **16 px** | — |
| Champs de saisie | Inter | 400 | **16 px partout** | — (en dessous, iOS zoome sur le champ) |
| Méta, légende | Inter | 500 | 12-13 px | — |

## 5. Formes

| Jeton | Valeur | Usage |
|---|---|---|
| `--radius-xs` | 6 px | case à cocher, pastille de couleur |
| `--radius-sm` | 8 px | puce, élément de liste compact |
| `--radius-md` | 12 px | champ, menu déroulant |
| `--radius-lg` | 16 px | carte dense (tableau, tuile) |
| `--radius-xl` | 20 px | carte standard (`.cnx-card`) |
| **nouveau** `--radius-2xl` | 28 px | panneau, modale, bandeau HÉROS |
| `--radius-pill` | 999 px | bouton, badge, onglet segmenté |

Ombres : celles du thème (`--cnx-shadow-xs` à `-lg`), teintées `rgba(9,13,24,…)`. Une carte au repos n'a qu'un
filet ; l'ombre signale ce qui flotte (menu, modale, carte survolée cliquable).

## 6. Le fil — la signature

Dans les films, un trait au dégradé de marque, extrémités rondes, précédé d'un point blanc cerclé, relie les
étapes. Dans l'outil, il devient **la barre d'avancement** — un seul usage par écran :

- la progression de la période en cours (accueil client, en-tête de site) : trait de 6 px, point blanc cerclé à
  la date du jour ;
- la chronologie d'une demande (reçue → analysée → prévue → en ligne) : trait vertical, étapes franchies au
  dégradé, étapes à venir en `--line-strong`.

Il se trace à vitesse régulière (`ease-in-out`), une fois, à l'arrivée ; il ne boucle jamais.

## 7. Composants — du thème CNX à l'outil

| Thème CNX | Composant de l'outil | Ce qui change |
|---|---|---|
| `.cnx-btn` (pilule, `gap` 10 → 17 px au survol, flèche qui part en diagonale) | `Button` (`components/ui.tsx`) | variantes `primary` (encre), `accent` (dégradé, une par écran), `soft`, `ghost`, `danger` ; taille compacte pour la console |
| `.cnx-badge`, `.cnx-badge-accent`, `.cnx-badge-glass` | `StatusBadge`, `RiskBadge`, **nouveau** `VerdictBadge` | pilule, icône 14 px, libellé toujours présent |
| `.cnx-tagline` / surtitre des sections | `PageHeader` (prop `eyebrow`) | surtitre Inter 700 capitales + titre Jakarta |
| `.cnx-card`, `.cnx-card-bordered`, `.cnx-card-accent-hover` | `.card` de `globals.css` | rayon 20, filet ; survol accentué **seulement** si la carte entière est un lien |
| héros du site | **nouveaux** `HeroBand` (bandeau compact) et `AuthShell` (connexion) | registre HÉROS ; aucun nuanceur WebGL |
| `.cx-chip` des films | **nouveau** `Chip` | mot-clé, ville, filtre actif ; retirable au clavier |
| accordéon / FAQ | `Disclosure` | motifs d'un verdict, détail d'un brief |
| formulaires (§ 22 du thème) | `FormField`, `FieldError` | champ 16 px, rayon 12, erreur sous le champ, `aria-describedby` |
| — | **nouveaux** `ConfirmDialog`, `Skeleton`, `Toast`, `Timeline` | remplacent `confirm()`, les « Chargement… » textuels, les alertes muettes |
| icônes du thème (trait 1,7) | `lucide-react` (déjà installé) au trait 1,75 | une seule famille d'icônes |

Composants propres aux demandes (L3) : `KeywordRequestForm`, `RequestCard` (mot-clé, badge de verdict, date,
une phrase de motif), `RequestTimeline` (le fil), `RequestQueueTable` (console, L5).

## 8. Mouvement

Repris du thème et des films, réduit à ce qu'un outil supporte :

| Jeton | Valeur | Usage |
|---|---|---|
| `--ease` | `cubic-bezier(.165,.84,.44,1)` | toutes les transitions |
| `--dur-fast` | 150 ms | couleur, fond, bordure |
| `--dur` | 250 ms | apparition d'un menu, d'un toast |
| `--dur-slow` | 500 ms | l'allongement du bouton au survol (« le survol doit glisser et non claquer ») |

- Listes : entrée échelonnée de 60 ms, opacité et 8 px de translation, au premier rendu seulement. Une liste
  s'y abonne par la classe `.stagger` (`components/ui.css`) : listes de
  l'espace client. Jamais les tableaux ni les tuiles de chiffres. À partir du neuvième élément, tous arrivent
  ensemble.
- Arrivée d'une modale : 250 ms, échelle 0,98 → 1, le fond en 150 ms. Elle part sans animation, donc plus vite
  qu'elle n'arrive.
- La courbe ne s'écrit que dans `components/tokens.css` : `components/ui-rules.test.ts` refuse toute transition ou
  animation hors `var(--ease)` (hors boucles `linear` : toupie, chatoiement).
- **Aucun rebond, aucun ressort** sur l'interface ; un titre posé ne bouge plus.
- `prefers-reduced-motion: reduce` : plus aucune translation ni échelle, les fondus restent sous 150 ms.

**Interdits** (repris des films, adaptés à l'outil) : halo, néon, particules ; cartes en verre sur fond clair ;
tout centré ; tout en fondu-montée ; grille de dix tuiles de chiffres (quatre au plus par vue) ; chiffre sans
source ; dégradé sur du texte courant.

## 9. Les coquilles

### 9.1 Espace client — mobile d'abord (375 px)

```
┌───────────────────────────────┐
│ [✕] CNX SEO Engine        ☰  │  barre haute blanche, symbole CNX 28 px
│ Plomberie Martin ▾            │  sélecteur de site (si plusieurs)
├───────────────────────────────┤
│░░ HÉROS (compact, rayon 28) ░░│
│ PÉRIODE EN COURS              │  surtitre
│ 20 nov. → 4 déc.              │
│ ━━━━━━━○──────────────        │  le fil, point à aujourd'hui
│ 7 pages prévues · 3 en ligne  │
│ [ + Proposer un mot-clé  → ]  │  bouton accent (dégradé)
├───────────────────────────────┤
│ Vos demandes            Tout →│
│ ┌───────────────────────────┐ │
│ │ plombier urgence troyes   │ │
│ │ ● Prévue le 28 nov.       │ │
│ └───────────────────────────┘ │
│ ┌───────────────────────────┐ │
│ │ adoucisseur d'eau         │ │
│ │ ◐ Gardée pour la période  │ │
│ │   suivante                │ │
│ └───────────────────────────┘ │
│ Dernières pages en ligne      │
│ …                             │
├───────────────────────────────┤
│ Accueil Demandes Pages Résultats│  navigation basse, 4 entrées, cibles ≥ 44 px
└───────────────────────────────┘
```

À partir de 1 024 px : navigation basse → barre latérale fine, contenu sur deux colonnes (demandes à gauche,
période et pages à droite).

### 9.2 Proposer un mot-clé

Feuille montante sur mobile, modale sur ordinateur.

```
Proposer un mot-clé
───────────────────────────────────────────
Mot-clé *
[ plombier urgence troyes            ]
  Ce que vos clients tapent dans Google.

Ville (facultatif)        [ Troyes        ▾ ]
Pourquoi ce mot-clé ? (facultatif)
[ Nouveau service, saison, question         ]
[ fréquente de vos clients…                 ]
Pour quand ?   (•) Dès que possible  ( ) Avant le [__/__]

        [ Envoyer la demande  → ]

Le moteur vérifie en moins d'une minute si ce mot-clé peut entrer
dans la période en cours. Sinon, il le garde pour la suivante :
aucune demande n'est perdue.
```

### 9.3 Le détail d'une demande

```
plombier urgence troyes                       [● Prévue le 28 nov.]
━ Reçue                     25 nov., 14:02
━ Analysée                  25 nov., 14:03
│   Intégrée à la période en cours.
│   Pourquoi : aucune page de votre site ne vise encore cette recherche,
│   et Google la propose quand on tape « plombier troyes ».
━ Prévue                    28 nov.
○ En ligne                  —
                                        [ Retirer la demande ]
```

### 9.4 Résultats Google (client, ESP-5)

```
RÉSULTATS GOOGLE
Vos 28 derniers jours                      [ 28 j ▾ ]
┌─────────────────┐ ┌─────────────────┐
│ Visites depuis  │ │ Apparitions     │   deux tuiles, pas plus
│ Google          │ │ dans Google     │
│ 214   ▲ +18 %   │ │ 9 870  ▲ +6 %   │   variation contre les 28 jours d'avant
└─────────────────┘ └─────────────────┘
┌───────────────────────────────────┐
│  ╱╲    ╱╲╱╲      ╱‾‾╲             │   courbe des visites par jour, série 1
│ ╱  ╲__╱    ╲____╱    ╲__          │
└───────────────────────────────────┘
Les pages qui amènent le plus de visites (5)
Les recherches qui vous trouvent (5)
Source : Google Search Console · du 28 oct. au 24 nov. · mise à jour chaque nuit
```

Sans Search Console reliée : état vide (registre HÉROS) « Vos résultats apparaîtront ici dès que CNX aura relié
votre site à Google », jamais un zéro qui ferait croire à une absence de visites.

### 9.5 Console opérateur — la file des demandes (L5)

```
DEMANDES CLIENTS
Demandes                           [ À examiner 3 ] [ Toutes ] [ Site ▾ ]
┌──────────────┬───────────────────────────┬───────────────────┬─────────┬───────────────────────────┐
│ Site         │ Mot-clé                    │ Avis de l'outil   │ Reçue   │                           │
├──────────────┼───────────────────────────┼───────────────────┼─────────┼───────────────────────────┤
│ Martin       │ adoucisseur eau reims      │ ◆ Hors zone       │ il y a 2 h │ [Prévoir] [Reporter] [Refuser…]  │
│              │ « nouveau secteur depuis   │   (Reims)         │         │                           │
│              │   octobre »                │                   │         │                           │
└──────────────┴───────────────────────────┴───────────────────┴─────────┴───────────────────────────┘
```

« Refuser… » ouvre une `ConfirmDialog` avec un motif obligatoire, montré tel quel au client. On y vient de l'accueil
(« À faire ») ou des Réglages d'un site, qui ouvrent la même file (U6) : une demande n'a pas d'onglet à elle.

### 9.6 Console opérateur — la coquille (L5)

Rail blanc de 248 px : symbole CNX + « SEO Engine » en tête ; « Accueil » (avec le compteur des choses à faire),
« Prospection » ; puis « Vos sites », un site par ligne, et « Ajouter un site » ; « Horaires » (§ 9.8) et « Paramètres » en bas (U2). Les onglets
d'un site ne vivent que dans sa page. En dessous de 1 024 px : barre haute + tiroir. L'en-tête d'un site devient un bandeau HÉROS compact : nom, adresse, période
en cours tracée par le fil.

Quatre onglets, jamais un de plus : Sujets, Pages, Résultats, Réglages (U6, `components/site-tabs.ts`). La liste des
sites n'existe plus : le menu les nomme, l'accueil dit ce qui manque à chacun, et ceux qui sont désactivés y ont leur
section. Une ancienne adresse mène toujours quelque part (`app/(dashboard)/old-addresses.test.ts`).

### 9.6 bis L'onglet « Sujets » d'un site (U3)

Premier onglet du site : de l'offre à l'écriture, une campagne à la fois.

- La campagne en tête : son état (« Active », « En pause »), ses deux gestes, et cinq étapes (fiche offre, recherche,
  choix, écriture, résultats) dont une seule attend : pastille jaune quand c'est à l'opérateur, bleue quand c'est à l'outil.
- Une question, « Faut-il une page pour cette recherche ? », et une ligne par recherche : ce que veulent ceux qui la
  font, combien ils sont, [Écrire la page] [Non]. Recliquer défait le choix ; la ligne garde sa place.
- **« Lancer l'écriture »** suit l'écran dans un bandeau HÉROS collé en bas, seulement quand il y a quelque chose à
  lancer. Il dit combien de pages, la première et la dernière date.
- Dessous : pages prévues, recherches auxquelles le site répond déjà, pages en ligne, recherches écartées.

### 9.6 ter L'onglet « Pages » d'un site (U4)

Une ligne par page, de la prévue à la publiée : date, titre, une phrase, une étiquette, un bouton.

- L'ordre dit quoi faire : d'abord ce qui attend l'accord de l'opérateur, puis ce qui s'écrit ou va s'écrire, puis le passé.
- Cinq filtres avec leur nombre (Toutes, À relire, Prévues, En ligne, Refusées), dans l'adresse. « Voir en calendrier »
  montre la même liste au mois ; à 375 px le mois devient une liste.
- **La ligne s'ouvre sur place** : le plan et la date d'une page prévue, le texte d'une page écrite (jamais son HTML
  brut) avec « Publier la page » juste dessous, les raisons en français d'une page refusée et le geste qui la débloque.
- Ce qu'un geste a donné se dit au pied de l'écran, pas dans la ligne : la page change de place, ou quitte la liste.
- « En ligne » ne compte que ce que les visiteurs voient ; une page envoyée mais pas visible dit « Pas visible », et pourquoi.
- Les pages trouvées sur le site et les posts de la fiche Google s'ouvrent d'ici, sans onglet à eux.

### 9.6 quater L'onglet « Résultats » d'un site (U5)

Ce que le site rapporte, puis un verdict et une action par page.

- Le titre est la réponse : « Google vous a amené 6 visites en 28 jours ». Dessous, trois chiffres dans un bandeau HÉROS :
  affichages, clics, pages connues de Google.
- Une ligne par page écrite par l'outil : le verdict (étiquette), ce que Google en fait, ce qu'il faut faire, ses
  affichages. « À faire : » n'apparaît que si quelqu'un doit agir ; sinon la ligne dit « Rien à faire », et pourquoi.
- L'ordre dit quoi reprendre : ce que personne ne peut voir, puis ce qui rapporte le plus vite, puis ce qui va bien,
  puis ce qui attend. Quatre filtres avec leur nombre, dans l'adresse.
- Une étiquette dit un fait (« Toujours invisible », « Trop loin »), jamais un ordre : l'action a sa phrase.
- La ligne s'ouvre sur ses chiffres, sans bouton d'action : l'outil signale seul les pages à Google, et ne réécrit pas
  une page en ligne.
- En bas : les recherches inattendues (repliées), les avis Google, et trois détails qui s'ouvrent d'ici (les recherches
  du site, toutes ses pages dans Google, ce que l'outil a écrit).
- « Affichages », « clics », « place » : jamais « impressions », « CTR », « position » ni « indexation ».

### 9.6 quinquies L'onglet « Réglages » d'un site (U6)

Tout ce qui se règle, sur un seul écran, dans l'ordre où l'on y vient : Google, le site et ses accès, la lecture du
site, la publication, l'accès client, et la suppression en dernier.

- **Une ligne par chose** (`SettingsRow`) : son nom, une étiquette d'état, une phrase qui dit ce que cet état change,
  ses boutons. Pas de tuile, pas de tableau.
- Le détail technique (dossiers, dates, nombre de lignes) est replié : on ne l'ouvre que si quelque chose ne va pas.
- **« Publication »** répond à une question par type de site : ce compte WordPress peut-il publier, et quelle extension
  portera le titre ? les pages d'un dépôt auront-elles l'en-tête et le pied de page du site ? Ce qui n'a pas été vérifié
  dit « Pas vérifié », jamais « Prêt ».
- Chaque section a son ancre (`#google`, `#site`, `#analyse`, `#modele`, `#acces-client`), son titre s'affiche avant
  son contenu, et l'accueil y mène tout droit.
- Un secret enregistré ne s'affiche jamais ; son champ vide veut dire « inchangé ». Supprimer demande de retaper le nom.

### 9.7 Prospection (docs/cadrage-leads.md)

La console a quatre onglets (P9h, `LeadsTabs`) : « Vue d'ensemble », « Audits », « E-mails », « Suivi » ; ils
remplacent les liens « Retour » d'un écran à l'autre. Deux publics. Aucun écran ne dit « lead », « token » ni « SIREN » à l'écran : « prospect », « lien »,
« numéro d'entreprise ».

- **Console « Prospection »** (`/leads`, et `/` de leads.cnx-solutions.fr) : la coquille de la console (§ 9.6),
  ordinateur d'abord. En P0, l'en-tête et un état vide qui dit que rien ne part sans validation. En P1, un bandeau
  (collecte en service, coupée, ou clé absente, avec le lien vers Paramètres), deux chiffres (entreprises gardées,
  dernière journée lue) et le tableau des dernières collectes : lues, gardées, écartées avec leurs motifs. En P2, deux
  chiffres de plus (domaines trouvés pour les entreprises, dont avec un site) et une colonne « Source » au tableau :
  « Entreprises (Insee) » ou « Domaines .fr (AFNIC) », qui nomme aussi l'AFNIC comme ses conditions le demandent. En P3, une
  seconde rangée de quatre chiffres : sites lus, prospects, « Site confirmé » (il affiche leur numéro d'entreprise) et
  adresses trouvées, avec leur part des prospects. En P5, la file de
  validation sur le modèle de la file des demandes (§ 9.5) : une ligne par e-mail prêt, l'entreprise, sa ville, la
  classe de son site, l'audit dépliable, et [Valider] [Corriger] [Écarter…]. « Écarter… » ouvre une `ConfirmDialog`.
  Construite en P5 sur son propre écran, `/leads/envois` (`components/leads/MessageQueue.tsx`), où mène un bandeau de
  `/leads` : en tête, l'état de l'envoi (coupé et pourquoi, en pause et pourquoi, ou « L'envoi tourne ») avec
  « Mettre en pause » / « Reprendre l'envoi » (reprendre passe par une `ConfirmDialog`), puis quatre chiffres (envoyés
  aujourd'hui sur le plafond du jour, envoyés sur 30 jours et réponses, rebonds, plaintes), puis trois onglets
  « À valider », « Validés », « Envoyés », paginés par 20. Chaque ligne : l'étape (premier e-mail ou relance),
  l'entreprise et sa ville, son site, la preuve ou l'indice, l'adresse et la page où elle a été lue ; au centre, deux
  plis, « Ce que son concurrent a de plus, dans les mots de l'audit » et « L'e-mail tel que le prospect le verra » (P9c : l'objet, puis l'e-mail rendu
  dans un cadre `sandbox` : ni script, ni lien qui s'ouvre). « Corriger » ouvre une `ConfirmDialog` à deux champs (nom de l'entreprise, objet) qui valide en même temps. Une ligne disparaît
  dès le geste, revient avec les mots du serveur s'il refuse ; « A répondu » sur un e-mail envoyé. En P6, deux gestes
  de plus sur un e-mail envoyé, « Devenu client » (qui ouvre l'ajout d'un site, pré-rempli du nom et de l'adresse du
  site, la ville et l'activité dans un bandeau) et « A refusé » ; la date à laquelle le prospect a ouvert son audit, et
  « validé par son segment automatique » quand ce n'est pas l'opérateur. Puis un écran **Suivi** (`/leads/suivi`), où
  mènent `/leads` et `/leads/envois` : trois onglets de période (30, 90, 365 jours) ; neuf chiffres, un par statut
  (repérées, qualifiées, e-mail prêt, envoyé, audit consulté, ont répondu, clients, ont refusé, opposées) ; un tableau
  des taux par activité, région ou source du site (onglets), chaque nombre avec sa part en dessous ; enfin
  « Envoi automatique par segment », paginé par 20 : chaque segment, ses envois, réponses, rebonds et plaintes sur
  90 jours, et son état — « Automatique depuis le … » avec [Repasser en manuel], immédiat, ou [Passer en automatique],
  qui passe par une `ConfirmDialog` disant ce qui change ; un segment qui ne remplit pas les conditions dit pourquoi
  (« Une plainte », « Encore 15 e-mails avant de pouvoir juger »). Les tableaux défilent à 375 px, la colonne
  « Segment » garde une largeur lisible.
- **Audits** (`/leads/audits`, P9h, `components/leads/AuditList.tsx`) : tous les audits, avec ou sans e-mail. Cinq vues,
  « Nouveau modèle » (par défaut), « Un concurrent devant », « Boutiques en ligne » (P9f), « Sites en préparation » (P10), « Ancien modèle », paginées par 20, les plus d'écarts
  d'abord. Chaque ligne : l'entreprise, son site, le jour de l'audit et la vitesse donnée par Google ; au centre, où en
  est l'audit (« Un concurrent devant », « Aucun écart net », « Audit incomplet : comparaison cette nuit », « Audit incomplet : comparaison à venir »,
  « Pas de recherche locale », « Fenêtre passée »), sa place, puis ce qui manque pour qu'un e-mail en sorte et quand ;
  à droite « Voir l'audit », la page du prospect, sans compter une ouverture. Une boutique en ligne montre sa place sur
  Google, pas sur Maps (`ShopStanding`) : le produit cherché, le concurrent comparable, et, replié, qui tient la page.
- **Page d'audit** (`/a/<lien>`, P4, refaite en P8) : vue par le prospect, depuis son téléphone. Mobile d'abord
  (375 px), affichée en moins de 2 s, aucun script. Même registre que l'espace client (§ 9.1) : logo CNX, l'adresse de
  SON site en titre, puis comment il se présente à Google — son titre et sa description, cités et coupés comme dans
  les résultats. Ensuite tous les constats à corriger (rouge) ou à améliorer (ambre), « Ce qui va bien » en liste, un
  seul appel à l'action (répondre à l'e-mail). Aucun chiffre qu'on ne peut pas prouver, aucun mot sur la façon dont CNX
  a trouvé l'entreprise. `components/leads/AuditView.tsx`, `app/(prospect)/prospect.css`. Au pied, « Vos données et vos
  droits » et « Ne plus recevoir nos messages ». Même registre pour la politique des prospects (`/confidentialite`).
  En P9b, quand sa place sur Google Maps est connue, la page s'ouvre sur elle : l'adresse de son site (un lien), une phrase
  de titre, sa place en grand ; puis les trois premiers et lui, en barres selon leurs avis ; le tableau « Vous / Concurrent »
  (rouge : son retard ; vert : l'avance, de l'un ou de l'autre ; gris : égalité, ou inconnu ; jamais de rouge chez le
  concurrent) ; « Pourquoi on l'appelle avant vous » ; les quatre notes de Google en anneaux, aux couleurs de Google (90,
  50) ; ce que dit son site ; trois gestes au plus. P9d y ajoute, après « Pourquoi on l'appelle avant vous », le nombre de clients : le
  résultat en grand sur vert, puis chaque terme du calcul sur sa ligne, et « Une estimation, pas une promesse ». Barres et anneaux sont des SVG dont la taille est un attribut : la CSP
  de la page refuse un `style`. `components/leads/AuditRival.tsx`, `lib/leads/audit-rival-text.ts`.
- **Boutique en ligne** (P9f, `components/leads/AuditShop.tsx`, `lib/leads/email-shop.ts`) : les mêmes cartes que pour un
  métier d'une ville, sur Google au lieu de Google Maps. « Qui vos clients voient d'abord » liste les trois premiers
  sites, la boutique comparée et « Vous » à sa place, sans barre : une page dédiée au produit se dit en vert, à droite.
  Le nombre de clients devient un nombre de visites. Sans boutique comparable, ni tableau ni « pourquoi » : la page dit
  ce qui l'arrête (cachée à Google, ou inconnue de lui) et par quoi commencer.
- **Site en préparation** (P10, `components/leads/AuditLaunch.tsx`, `lib/leads/email-launch.ts`) : rien en rouge pour une
  page qui attend. La page s'ouvre sur ce que le site disait, cité avec sa date ; puis les premiers sur Google Maps et le
  nombre de clients, ou, sans recherche locale, un chiffre d'étude sur vert avec sa source ; ce qui doit être prêt le
  jour de l'ouverture ; l'outil du métier, en trois points et une phrase sur l'IA. L'e-mail suit le même ordre, avec deux
  cases grises pour ce que CNX peut préparer : une offre n'est pas un chiffre, elle n'a pas de couleur. Dans la file, le
  pli dit « Son site est en préparation : ce que l'e-mail lui propose ».
- **E-mail au prospect** (P9c, `lib/leads/email.ts`, `email-blocks.ts`) : le cadre bleu nuit de tous les e-mails. En titre, le
  premier écart (« On ne vous trouve pas »). Puis deux cases côte à côte, « Vous » en rouge et le premier en vert : la
  place en grand, les avis dessous ; deux lignes de chiffres sur les sites, mêmes couleurs que l'audit ; le nombre de clients sur vert, avec son calcul en petit
  dessous (P9d) ; un bouton, un
  lien, un geste à faire, la signature. Tient à 375 px, sans image. Un chiffre dit toujours la même chose que sa couleur.
- **Désinscription** (`/desinscription/<lien>`, P4) : la coquille `AuthShell` de la désinscription de l'espace
  client. Un bouton, une confirmation, rien d'autre. Elle ne change rien à l'ouverture : un bouton poste.

### 9.8 Les horaires (`/horaires`)

Tout ce que l'outil fait seul, et à quelle heure. Demandé par CNX le 30/12/2026 : devant un écran qui attend, on doit
savoir quand il bougera.

- **Une seule liste d'heures** (`src/core/domain/schedule/agenda.ts`) : le planificateur la suit, les écrans la lisent.
  Une heure écrite ailleurs finit par annoncer un passage qui n'existe plus.
- **Une ligne par tâche** (`ScheduleList`) : ce qu'elle fait, son prochain passage en gras (« cette nuit à 1 h 30 »,
  « aujourd'hui entre 12 h 50 et 13 h 10 » quand elle part avec un retard au hasard), puis son rythme.
- **À l'arrêt** : aucune heure n'est annoncée. La ligne dit pourquoi, avec un lien vers ce qui la relance.
- Le même composant montre les sept étapes de la prospection sur `/leads`, avec leur dernier résultat.
- **La file des e-mails** dit quand la nuit en prépare d'autres, quand la place de chaque prospect sera lue sur Google
  Maps, et pourquoi un e-mail attend. Celui dont l'audit ne peut pas être refait porte « En attente du site », sans
  [Valider] ni [Corriger], et ne compte pas dans « À valider ».
- Une prévision de sujets donne son heure (« demain vers 19 h 50 »), plus « demain soir ».

## 10. Voix et vocabulaire

Le ton du site : simple, sans superlatif, un chiffre vérifiable plutôt qu'un adjectif. L'outil ne montre jamais
un nom de table, de tâche ou de colonne.

| Terme interne | Console opérateur | Espace client |
|---|---|---|
| cycle | Calendrier en cours (du … au …) | Période en cours |
| slot / créneau | Page prévue | Page prévue |
| brief | Plan de la page | — (jamais montré) |
| gate / refus de contrôle | Bloquée au contrôle qualité | — |
| `pillar` / `child` / `local_pack` | Page pilier / page détaillée / page locale | — |
| generation | Rédaction | Page |
| `published` | Publiée | En ligne |
| keyword request | Demande client | Votre demande |
| `covered` | Couverte | Déjà couverte |
| `deferred` | Reportée au prochain calendrier | Gardée pour la période suivante |
| `review` | À examiner | À l'étude chez CNX |

Chaque terme vit **une** fois dans `lib/glossary.ts` (L5b), avec sa lecture opérateur et sa lecture client ; les
modules de libellés en dérivent (`lib/client-space/labels.ts`, `lib/keyword-requests/operator-labels.ts`), et un
test vérifie qu'aucun libellé client ne contient un mot du moteur. Les libellés client vivent dans **un** module
(`lib/client-space/labels.ts`, à côté de `lib/publishing/refusal-labels.ts`), jamais en dur dans un écran.

## 11. Accessibilité

- Contraste AA partout : les valeurs ci-dessus sont celles que le thème CNX a mesurées ; tout nouveau couple
  texte/fond se mesure avant d'entrer dans `tokens.css`.
- Focus visible : anneau `--accent-ring` de 3 px, jamais retiré.
- Tout statut a un libellé ou une icône, jamais la couleur seule.
- Cibles tactiles ≥ 44 px dans l'espace client ; champs à 16 px.
- La modale piège le focus et se ferme à Échap ; le toast est annoncé (`role="status"`).
- Le lien d'évitement « Aller au contenu » de la console est conservé.

## 12. Ce qu'on ne reprend pas du site CNX

- Le fond WebGL du héros (`hero-shader.js`) : un dégradé CSS suffit, et un outil ne charge pas de nuanceur.
- Les bandeaux défilants, les titres révélés au défilement, les comparateurs d'images.
- Le rythme vertical de 120 px et les tailles d'affiche (`.cnx-display`) : un outil est dense.
- Le monde SAP violet comme habillage de page : le violet ne sert qu'au dégradé de marque et à une série de
  graphique.
- Les photos et les mises en situation dessinées : l'outil montre des données, pas une vitrine.
