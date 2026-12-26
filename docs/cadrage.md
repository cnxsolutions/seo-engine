# SEO Engine — cadrage : espace client, demandes de mots-clés, refonte UI/UX

Chantier demandé par CNX Solutions le 25/11/2026. Ce document est à valider avant la première ligne de code.

**Sources, dans l'ordre où elles prévalent**

1. **La demande de CNX** (25/11/2026) : donner un accès aux clients branchés sur le moteur ; leur permettre de
   proposer des mots-clés ; le moteur intègre une demande au cycle en cours si c'est judicieux, sinon la garde pour
   un cycle suivant ; refondre l'UI/UX de tout le projet selon la DA de CNX Solutions (site et films).
2. **Le code**, pour tout ce qui existe déjà : `origin/main` à `450da64` (#28), relevé le 25/11/2026 —
   1 283 tests verts sur 79 fichiers, graphe graphify à jour (3 859 nœuds).
3. **Les demandes du 30/11/2026** : changer depuis l'outil, et non plus dans le `.env` du serveur, les réglages des
   e-mails, du fournisseur d'IA et les clés (L8) ; puis, OpenAI à court de crédit, que Claude prenne le relais des
   tâches de fond et que l'analyse dise quand elle a été faite sans IA (L9).
4. **La DA de CNX**, pour toute valeur visuelle : `cnx-solutions/brand/README.md`,
   `cnx-solutions/wp-content/themes/cnx-solutions/assets/css/theme.css` (jetons `:root`), et
   `cnx-videos/film-presentation/SPEC.md` + `assets/cnx.css` (le registre des films).
5. **La demande du 08/12/2026** et l'audit qui l'a précédée (« Audit SEO du moteur », 08/12) : que les recherches
   réellement faites sur Google et Bing (questions « Autres questions posées », recherches associées, suggestions de
   saisie) soient prises en compte dans chaque page, selon les règles officielles de Google et les pratiques de
   Semrush ; corriger d'abord les défauts qui font refuser des pages (L11, L12). Code : `origin/main` à `7837e3e`
   (#62), relevé le 08/12/2026.

En cas d'écart, la demande l'emporte sur ce document, et le thème du site l'emporte sur toute valeur visuelle
recopiée ici.

Documents liés : [design.md](design.md) (identité visuelle, composants, écrans) · [../CLAUDE.md](../CLAUDE.md)
(règles de travail, instance unique) · [deploiement.md](deploiement.md) · [../db/README.md](../db/README.md).

---

## 1. Le projet en une page

| Élément | Valeur |
|---|---|
| Objectif | Chaque client branché sur le moteur a son espace : il voit sa campagne et ses résultats Google, propose ses mots-clés, et sait toujours ce que le moteur en a fait et pourquoi |
| Deux publics | **Le client** (dirigeant de TPE/PME, artisan, surtout sur téléphone) · **l'opérateur** (CNX, sur ordinateur) |
| Référence figée | `origin/main` `450da64`, 25/11/2026 |
| Échéance | **À fixer** (§ 7, décision 14) |
| Cibles | Espace client : mobile d'abord, utilisable à 375 px, < 2 s · Console opérateur : desktop d'abord, utilisable sur mobile |
| Distribution | La **même** application, le **même** conteneur, le **même** domaine (`seo.cnx-solutions.fr/espace`) |
| Données | La base Supabase existante, trois tables et deux fonctions ajoutées (migrations `022` espace client, `023` résultats Google, `024` demandes ; la `021` du L0 active le RLS) |
| Environnements | **Développement, tests et recette : Supabase en local** (CLI + Docker, § 4.8) · Production : le projet Supabase hébergé, touché seulement pour appliquer une migration avant un merge (décision 16) |
| E-mails | Expéditeur **`contact@cnx-solutions.fr`**, par le compte SMTP déjà utilisé par le site CNX ; en local, aucun envoi réel (décision 17) |
| Contrainte qui prime | **Une seule instance** : le planificateur `node-cron` tourne dans le process (CLAUDE.md). Rien dans ce chantier ne la remet en cause |

**La demande, découpée en trois.**

1. **Un accès client.** Un client invité par CNX se connecte et ne voit que son ou ses sites.
2. **Les demandes de mots-clés.** Le client propose un mot-clé. Le moteur l'analyse en moins d'une minute et rend
   un verdict motivé : *intégrée à la période en cours* (une page prévue est remplacée), *gardée pour la période
   suivante* (stockée, consommée en priorité au prochain plan), *déjà couverte* (lien vers la page) ou *à l'étude
   chez CNX*. **Aucune demande n'est jamais perdue** : une demande reportée reste en tête de file jusqu'à ce qu'un
   plan la consomme.
3. **La refonte UI/UX** de tout le projet aux couleurs, à la typographie, aux formes et au mouvement de CNX
   Solutions, avec la suppression du jargon technique visible.

**Hors périmètre (V1)** — chaque point est une demande à part :

- le client ne modifie **ni** la campagne (fréquence, communes, types de pages, publication automatique), **ni** un
  contenu, **ni** un réglage de site ; il ne relit pas les pages avant publication ;
- aucune inscription libre : un client n'existe que parce que CNX l'a invité ;
- ni facturation, ni abonnement, ni messagerie, ni application mobile, ni autre langue que le français ;
- le client ne voit ni les modèles d'IA, ni les coûts, ni les prompts, ni les données SERP brutes, ni les autres
  clients ; de Search Console, il ne voit que ses propres résultats, simplifiés (ESP-5) ;
- pas de mode sombre (le bloc sombre actuel de `components/tokens.css` n'est pas maintenu, décision 11) ;
- pas de sous-domaine dédié ni de nouveau vhost sur le VPS partagé.

**Conséquences techniques** (YAGNI) : pas de route d'inscription ; pas de rôle au-delà de « membre d'un client » ;
l'opérateur garde la barrière HTTP Basic actuelle en V1 (décision 7) ; pas de temps réel (un rafraîchissement
suffit) ; pas de framework i18n (un module de libellés centralisé, comme `lib/publishing/refusal-labels.ts`).

### Extension du 08/12 : la génération et les recherches des clients (L11, L12)

| Élément | Valeur |
|---|---|
| Objectif | Chaque page répond aux questions que les gens posent **réellement** sur son mot-clé (Google et Bing), et n'est plus refusée pour un défaut du moteur |
| Référence figée | `origin/main` `7837e3e` (#62), 08/12/2026 |
| Constat de départ | Le moteur lit déjà Google (SerpApi) et les suggestions de Google et Bing, mais une fois par plan, sur 5 requêtes construites avec la première commune, et seulement pour choisir les sujets : rien n'en arrive à la rédaction ni au contrôle. Les refus du 07–08/12 viennent de trois défauts du code (longueur gonflée, page comparée à elle-même, lien vide) |
| Données | Une migration, `030` (le moteur de recherche entre dans la clé du cache `serp_snapshots`). La fiche de recherche et la couverture vivent dans `generations.page_payload` (décision 39) |
| Coût ajouté | Deux recherches SerpApi par page (Google, Bing), mises en cache 7 jours ; quelques centaines de jetons de consigne |

**Hors périmètre** — les lots C, D et E de l'audit, chacun une demande à part : les pages par ville (plafond, faits
locaux vérifiés, repli sur les communes de l'Aube) ; les données structurées (Article, fil d'Ariane, avis
auto-attribués, LocalBusiness) ; la mesure après publication (PageSpeed, Core Web Vitals) ; la **mise à jour des
pages existantes**, que la décision du 17/10 exclut toujours ; une source de volume de recherche ; d'autres moteurs
que Google et Bing (décision 40). Le client ne voit toujours aucune donnée SERP brute.

**Conséquences techniques** : le plan ne change pas (ses 5 requêtes racines servent toujours à choisir les sujets) ;
aucune nouvelle tâche du planificateur, la lecture se fait dans la rédaction existante ; aucune colonne ajoutée à
`generations`.

---

## 2. Inventaire des fonctionnalités

Les identifiants nomment les branches et les PR (`feat/L3-KW-4-verdict`). État : ✅ existe · 🟡 partiel ou à
reprendre · ❌ absent · ❓ à vérifier.

### ACC — Accès et comptes

| ID | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| ACC-1 | L'opérateur invite un client depuis les **Réglages** d'un site (nom du client, e-mail) ; le client reçoit un e-mail d'invitation | demande | ✅ L1 (invitation = compte confirmé + code, voir § 4.4) | L1 |
| ACC-2 | Connexion **sans mot de passe** : code à 6 chiffres reçu par e-mail (lien en secours), seuls les e-mails invités reçoivent un code | décision 3 | ✅ L1 | L1 |
| ACC-3 | **Cloisonnement** : un membre ne lit et n'écrit que sur les sites de son client, vérifié côté serveur à chaque requête | règles dev | ✅ L1 (`scope.ts`, 3 contrôles) | L1 |
| ACC-4 | Révocation d'un accès par l'opérateur (effet immédiat), déconnexion, session qui expire | règles dev | ✅ L1 (révocation + blocage du compte ; 30 jours comptés depuis le code de LA session — claim `amr` —, sessions antérieures à une révocation refusées) | L1 |
| ACC-5 | Barrière : `/espace`, `/api/espace`, `/auth` sortent de la barrière Basic et passent par la session client ; tout le reste reste derrière `APP_ACCESS_SECRET`, fermé par défaut | `proxy.ts` | ✅ L1 (`lib/client-space/gate.ts`) | L1 |
| ACC-6 | Pages connexion, code expiré, accès révoqué, 403/404/500 de l'espace, en français, à la DA CNX | règles dev | ✅ L1 (accès retiré = page de connexion qui le dit ; 404 pour un site d'un autre client) | L1 |
| ACC-7 | L'opérateur voit qui a accès à chaque site et la dernière connexion | — | ✅ L1 (section « Accès client » des Réglages) | L1 |

### ESP — Espace client

| ID | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| ESP-1 | Accueil : la période en cours (dates, pages prévues / publiées), ses dernières demandes, bouton « Proposer un mot-clé » | demande | ✅ L2a (période, fil, pages prévues et en ligne) · L3 (trois dernières demandes, bouton « Proposer un mot-clé ») | L2 |
| ESP-2 | Pages en ligne : titre, adresse, date, « visible sur Google » ou « en cours d'indexation » | `lib/google/tracking.ts`, `lib/indexing` | ✅ L2a (trois états : visible, en cours d'indexation, « CNX vérifie ») | L2 |
| ESP-3 | Prochaines pages : sujet et date, sans type technique (« Pilier », « Enfant ») | `editorial_calendar` | ✅ L2a (titre du plan, sinon le sujet en français) | L2 |
| ESP-4 | Sélecteur de site quand un client en a plusieurs | — | ✅ L2a | L2 |
| ESP-5 | **Résultats Google** (décision 2) : clics et apparitions sur 28 jours comparés aux 28 précédents, courbe quotidienne, 5 pages et 5 recherches qui amènent le plus de visites ; source et période toujours affichées ; état vide utile si Search Console n'est pas reliée (« CNX s'en occupe ») | `gsc_performance`, `lib/google/performance.ts`, `SourceNote` | ✅ L2b (fonction SQL `client_search_summary`, migration 023 ; état vide « CNX s’en occupe » ou « données en route ») | L2 |
| ESP-6 | Mobile d'abord : tout l'espace utilisable à 375 px, chargé en < 2 s | règles dev | ✅ L2a, L2b (375 px et 1 280 px vérifiés, rendu serveur, une requête agrégée pour les résultats) | L2 |

### KW — Demandes de mots-clés

| ID | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| KW-1 | Formulaire : mot-clé (obligatoire), ville (facultative, proposée parmi les communes de la campagne), « pourquoi » (facultatif), « pour quand » (facultatif) ; plusieurs mots-clés d'un coup, un par ligne, 10 au plus | demande | ✅ L3 (affichage optimiste, erreurs sous chaque champ, ligne par ligne) | L3 |
| KW-2 | Validation serveur : longueur, nombre de mots, pas d'URL ; plafond de demandes ouvertes par site ; limite de débit | règles dev | ✅ L3 (domaine `normalize.ts` rejoué par la route ; plafond et doublons dans `submit_keyword_requests`, sous verrou du site ; 30 envois / heure par membre) | L3 |
| KW-3 | Analyse **asynchrone** par une tâche du planificateur (toutes les 2 min, lots de 5) : verdict, motifs, preuves | demande | ✅ L3 (`lib/keyword-requests/analyze.ts`, tâche `keywordRequests` ; contexte chargé une fois par site, verdicts écrits en un appel) | L3 |
| KW-4 | Verdict « Intégrée à la période en cours » : un brief est rédigé, il **remplace** une page prévue non entamée, la date est annoncée | demande | ✅ L4c (`lib/keyword-requests/placement.ts`, `swap_plan_item`) | L4 |
| KW-5 | Verdict « Gardée pour la période suivante » : stockée, consommée en priorité par le prochain plan | demande | ✅ L3 : verdict ; L4b : consommée par le plan suivant (premiers créneaux, un tiers au plus, jamais le pilier) | L3 (verdict) · L4 (consommation) |
| KW-6 | Verdicts « Déjà prévue le JJ/MM », « Déjà couverte par cette page », « Vous êtes déjà en tête sur Google » — avec le lien ou la date | `decideEditorialAction` | ✅ L3 | L3 |
| KW-7 | Verdict « À l'étude chez CNX » : hors zone, hors métier, ambigu | demande | ✅ L3 (+ site sans campagne, avis du modèle indisponible) | L3 |
| KW-8 | Suivi : chronologie reçue → analysée → prévue (date) → en rédaction → en ligne (lien) | demande | ✅ L3 : chronologie affichée, rafraîchie toutes les 10 s pendant l'analyse ; L4b : « en rédaction » et « en ligne » (lien), suivis toutes les 2 min depuis le créneau et sa génération | L3 · L4 |
| KW-9 | Le client retire une demande tant qu'elle n'est pas en rédaction | — | ✅ L3 (modale de confirmation ; retrait conditionnel au statut, jamais écrasé par l'analyse) | L3 |
| KW-10 | Console opérateur : file de toutes les demandes, filtres, arbitrage (intégrer maintenant, reporter, refuser avec motif, rouvrir), compteur « à examiner » dans le rail | demande | ✅ L5a (`/demandes`, onglet « Demandes » de chaque site, compteur du rail ; « intégrer » est répondu par la tâche des demandes en 2 min au plus) | L5 |
| KW-11 | Report sans perte : une demande non consommée (plan plein, quota atteint) reste en tête au plan suivant ; au-delà de 3 cycles d'attente, elle passe « à examiner » | demande | ✅ L4b (`deferred_cycles`, compté au démarrage d'un plan ; un créneau remplacé rend sa demande à la file) | L4 |
| KW-12 | E-mails : au client (verdict, mise en ligne), à l'opérateur (demande à examiner) — par une file d'envoi asynchrone | décisions 20 à 22 | ✅ L7 : file `email_outbox` remplie par un déclencheur dans la transaction du changement de statut (migration 027), tâche `emails` du planificateur toutes les 2 min, nouvelles d'un même membre regroupées, phrases de l'espace client (`labels.ts`, partagées avec `RequestItem`), désinscription par jeton (page publique + désabonnement en un clic RFC 8058), SMTP local seul hors production | L7 |
| KW-13 | Planification : les demandes en attente entrent dans **les deux** chemins de plan (manuel et renouvellement automatique) ; chaque brief issu d'une demande porte `client_request_id` et un repère « Demande du client » dans l'onglet Stratégie | `lib/planning/brief-plan.ts`, `lib/scheduler/cycle-manager.ts` | ✅ L4b | L4 |

### UX — Refonte de l'interface (tout le projet)

| ID | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| UX-1 | Jetons CNX dans `components/tokens.css` : surfaces froides, encre `#08090d`, accent `#0b6cf9`, dégradé de marque, rayons, ombres, mouvement — **noms de jetons et alias conservés** | DA | ✅ L0b (#31) : valeurs du thème CNX, noms et alias conservés, bloc sombre retiré | L0 |
| UX-2 | Typographie : Plus Jakarta Sans (titres, chiffres, boutons) + Inter (texte), par `next/font` | DA | ✅ L0b (#31) | L0 |
| UX-3 | Marque : symbole CNX, nom « CNX SEO Engine », favicon, titres de page ; fin de « AI Content Platform » et de l'éclair générique | DA, captures du site | ✅ L0b (#31) | L0 |
| UX-4 | Composants de base rhabillés : bouton pilule qui s'allonge, badge, carte, en-tête de page avec surtitre, champ, notice, état vide, onglets ; nouvelle **modale de confirmation** (remplace `confirm()`), squelette de chargement, toast | DA, règles dev | 🟡 L0b (#31) : bouton, badge, carte, surtitre, focus, `ConfirmDialog` (remplace les 2 `confirm()`) ; squelette et toast créés quand un écran en aura besoin (L2, L3) | L0 |
| UX-5 | Coquille opérateur repensée : rail (marque, sites, demandes), en-tête de site, navigation mobile | DA | ✅ L5b (sous 1 024 px : barre haute et tiroir — Échap, fond, lien, focus gardé ; en-tête de site en bandeau HÉROS avec le fil du cycle en cours) | L5 |
| UX-6 | Langage : plus de jargon interne visible (« gate », noms de tables, « slots ») ; un glossaire unique opérateur / client | DA (ton) | 🟡 L5b : `lib/glossary.ts` (statuts des demandes, types de page, termes du § 10 de design.md), libellés client vérifiés par test, motifs du moteur accentués ; L6c : réglages Google sans nom de table ni chemin de migration, niveaux d’accès Search Console en français ; L6d : l’assistant de stratégie ne propose plus la mise à jour d’une page existante (le moteur ne la fait plus), collisions d’adresse nommées pour ce qu’elles sont, type de site en toutes lettres ; L6f : Performances et Pages sans nom de table ni numéro de migration (la cause va au journal du serveur), « Scope » devenu « Périmètre », l’origine « Crawl » d’une page devenue « Analyse », les lectures illisibles du tableau de bord dites en mots (« les rédactions ») | L5 · L6 |
| UX-7 | Styles en ligne : **675** `style={{…}}` dans `app/` et `components/` → classes de composants ; aucun nouveau style en ligne | règles dev | 🟡 L6a : composants communs (`ui.tsx`, `charts.tsx`, rail, briefs) dans `components/ui.css`, 662 → 531, rendu identique au pixel sur 16 écrans × 2 largeurs ; L6b : tableau de bord et vues Performances (`dashboard.css`), → 454 ; L6c : Sites — liste, création, réglages, schéma CMS, écrans Google (`sites/sites.css`), → 298 ; L6d : Stratégie — onglet, plan et provenance, assistant de création, modification, dialogue de suppression (`strategy/strategy.css`), → 183 ; L6e : Calendrier et Publication (`calendrier/calendar.css`, `publication/publication.css`), → 62, plus les 8 styles que `rowStyle()` cachait derrière une fonction ; ✅ L6f : Performances et Pages (`performances/performances.css`, `pages/pages.css`), sélecteur de site, vue d’ensemble → **0** ; `components/ui-rules.test.ts` fait échouer la CI au premier style en ligne (ou `window.confirm()`) qui revient | L6 |
| UX-8 | États : chargement, succès, erreurs en ligne, états vides utiles, pages 403/404/500 en français | règles dev | 🟡 ; L6f : 404 et 500 de l’outil opérateur en français — dans le rail (`app/(dashboard)/not-found.tsx`, `error.tsx` qui relit le serveur avant de réessayer), hors rail pour une adresse inconnue (`app/not-found.tsx`) et en dernier recours (`app/global-error.tsx`, une mise en page en échec) ; aucun 403 côté opérateur (une seule porte, le secret d’accès, qui répond 401) ; l’espace client a les siens depuis le L1 | L6 |
| UX-9 | Accessibilité : contraste AA (valeurs CNX déjà mesurées), focus visible, clavier, `prefers-reduced-motion` | règles dev | 🟡 ; L6d : les bascules de l’assistant de stratégie (site, connecteur, portée, types de pages) disent leur état (`aria-pressed`) ; L6g : sous `prefers-reduced-motion`, les listes échelonnées n’attendent plus leur délai (la règle globale raccourcit les durées, pas les délais) | L0 · L6 |
| UX-10 | Mouvement CNX : courbe `cubic-bezier(.165,.84,.44,1)`, survols qui glissent, listes échelonnées, aucun rebond | DA | ✅ L6g : toutes les transitions et animations sur `var(--ease)` (le fil du cycle était en `ease-in-out`), survols qui changeaient sans transition (boutons-icônes, lignes de tableau, retour de l’en-tête de site, liens de l’espace client), arrivée des modales (250 ms, 0,98 → 1), entrée échelonnée `.stagger` sur les cartes de `/sites`, les sélecteurs de site et les listes de l’espace client ; `components/ui-rules.test.ts` refuse toute courbe écrite hors des jetons | L0 · L6 |
| UX-11 | Graphiques : série 1 = accent CNX, palette revalidée (contraste, daltonisme) contre les nouvelles surfaces | `components/charts.tsx` | ✅ L6g : série 1 `#0b6cf9`, série 7 `#6d4aff` ; validateur dataviz sur `#ffffff` — luminosité et chroma conformes, pire paire voisine ΔE 9,1 sous daltonisme (cible 8), 19,6 en vision normale ; aqua, jaune et magenta sous 3:1, couverts par le tableau jumeau de chaque graphique ; rampe séquentielle validée à part, inchangée | L6 |
| UX-12 | Écrans hérités : les redirections (`analyze`, `campaigns`, `calendar`…) inventoriées, les écrans morts retirés | — | 🟡 ; cartes de `/sites` (bloc « À faire » comprimé, valeurs qui débordent, constaté au L0b) ✅ L6c, avec le pied du formulaire de création qui débordait sur téléphone ; assistant de stratégie sur téléphone ✅ L6d (étapes Analyse et Plan qui coupaient leur bouton, listes de l’étape Contexte illisibles), avec le pied de la modification d’une campagne ; ✅ L6e : grille du mois à colonnes égales (débordait du panneau sur téléphone, colonnes inégales sur ordinateur), navigation du mois groupée, compteurs `.kpi-row` sur deux rangées au téléphone (tous les écrans, tableau de bord compris), action d’un bandeau `Notice` sous son texte au téléphone ; ✅ L6f : `SiteSwitcher` de `components/charts.tsx` retiré (rendu nulle part, avec ses styles `.site-select` et `.popover`), onglet Pages qui élargissait toute la page à 1280 px (une phrase pour lecteur d’écran sortait du cadre de défilement du tableau : `.scroll-x` la retient désormais, sur tous les tableaux), barre de filtre des Pages sur une ligne, adresses entières, cartes de « Pages publiées » sur téléphone (titre écrasé par son badge, carte ouverte qui coupait son texte à droite) ; les redirections de favoris (`analyze`, `campaigns`, `calendar`, `publish`, `generate`, `analytics`, `schema`, `strategy`) gardées : elles mènent toutes à l’onglet du site | L6 |

### QA — Qualité, sécurité, exploitation

| ID | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| QA-1 | **RLS activé sur toutes les tables**, sans politique (tout refusé hors clé de service), vérifié par un script — en local par un test, en production par une lecture seule — préalable à toute exposition de Supabase Auth | sécurité | ✅ L0a (#30) : la base reconstruite laissait les 30 tables lisibles par la clé publique ; migration `021`, et la baseline enregistre désormais l'état RLS | L0 |
| QA-2 | Tests d'isolation, **contre le Supabase local** : pour chaque route `/api/espace`, un membre du client A n'obtient rien du client B (404, pas 403) | sécurité | ✅ L1 : `db/client-space.db.test.ts` (isolation du module de portée, connexion réelle, révocation, expiration) · L3 : `db/keyword-requests.db.test.ts` (envoi et retrait sur le site d'un autre client → introuvable) | L1 |
| QA-3 | Limites de débit (connexion, envoi de demandes), en mémoire — compatible avec l'instance unique | sécurité | ✅ L1 : codes demandés et saisis (`lib/rate-limit.ts`) · L3 : envois de demandes (30 / heure par membre) | L1 · L3 |
| QA-4 | Documentation à jour : CLAUDE.md (1 283 tests, piège Vitest sous Git Bash), README, `db/README.md`, baseline régénérée après `021`, `022`, `023`, `024` | — | 🟡 | L0 puis chaque lot |
| QA-5 | Recette par lot sur le Supabase local : captures 375 px et 1 440 px, Lighthouse, parcours complet (codes de connexion lus dans Mailpit), écritures en base listées, puis base remise à zéro | dev-cadrage | ❌ | chaque lot |
| QA-6 | **Supabase local** : `supabase/config.toml`, schéma reconstruit depuis la baseline et les migrations, jeu de démonstration (deux clients, trois sites fictifs), une commande pour tout remettre à zéro (§ 4.8) | décision 16 | ✅ L0a (#30) | L0 |
| QA-7 | Tests d'intégration (`*.db.test.ts`, `npm run test:db`) contre le Supabase local : isolation, RLS, `swap_plan_item` sous concurrence, idempotence des migrations ; rejoués en CI dans un job dédié (décision 18) | décision 16 | 🟡 outillage et 24 tests au L0a (#30) ; isolation au L1 ; fonctions de la 025 au L4b ; `swap_plan_item` sous concurrence (créneau réclamé, retrait pendant la rédaction) au L4c | L0 (outillage) puis chaque lot |

### IA — Quand le fournisseur ne répond pas (L9, demandé le 30/11)

| ID | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| IA-1 | Les **tâches de fond** (analyse des concurrents, plan des briefs, verdict d'une demande, optimisation, analyse d'un dépôt Next.js) passent sur **Claude** quand OpenAI ne peut pas répondre du tout — clé absente, refusée, crédit épuisé — si une clé Anthropic est en service ; OpenAI est réessayé au bout de dix minutes, ou dès que sa clé change. La rédaction d'une page gardait le modèle de sa campagne : révisé par IA-4 | demande du 30/11, décision 26 révisée | ✅ L9 (`lib/ai/provider.ts`, `standIn`) | L9 |
| IA-2 | Une analyse faite **sans IA** le dit à l'écran (« Analyse simplifiée », avec sa cause), et ses mots ne sont pas transmis au plan comme des écarts | demande du 30/11 | ✅ L9 (`gapAnalysis.source`) | L9 |
| IA-4 | La **rédaction d'une page** a le même relais : sans crédit OpenAI, Claude Sonnet écrit à la place de GPT-5.x (Haiku à la place d'un « mini ») ; la génération enregistre le Claude qui l'a rédigée et le journal le dit. Révise la ligne « la rédaction garde le modèle de sa campagne » d'IA-1 | demande du 01/12 (« j'ai encore cela même si j'ai mis Claude » : une semaine de créneaux perdus sur un compte OpenAI vide) | ✅ (`lib/ai/page-types.ts`, `standInWriter`) | — |
| IA-5 | Un créneau en échec se **relance** depuis le calendrier : il repart avec un budget de tentatives neuf, sauf si sa page est en ligne ; une tentative qui n'a rien écrit rend son adresse, et le type de recherche n'entre plus dans une adresse | demande du 01/12, constat du 30/11 (`/informationnelle-demoussage-…`) | ✅ (`retryFailedSlot`, `failedRunUpdate`) | — |
| IA-3 | Les mots-clés lus dans les titres : une balise sépare deux mots, les entités sont décodées, une expression ne traverse pas le séparateur du titre, ne commence ni ne finit par un mot court, ne porte ni la marque du site ni l'article élidé | constat du 30/11 (« qui gèrevotre », « madrasa darseo ») | ✅ L9 (`extractKeywords`) | L9 |

### CFG — Paramètres de l'outil (L8, demandés le 30/11)

| ID | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| CFG-1 | Écran **« Paramètres »** dans le rail : un bloc par groupe (e-mails, OpenAI, Anthropic, SerpApi, connexion Google, indexation Google), qui dit d'où viennent ses valeurs (« Défini ici », « Valeur du serveur », « Non configuré ») et quand elles ont changé | demande du 30/11, décision 23 | ✅ L8 (`app/(dashboard)/parametres`) | L8 |
| CFG-2 | Enregistrement **chiffré** (AES-256-GCM, clé `SETTINGS_ENCRYPTION_KEY` du serveur) ; un groupe vient **entier** de l'écran ou du serveur, jamais d'un mélange ; le serveur sert de secours | décisions 24, 25 | ✅ L8 (`lib/settings`, migration 028) | L8 |
| CFG-3 | Un secret n'est **jamais rendu** au navigateur (les quatre derniers caractères d'une longue clé, l'adresse d'un compte de service) ; laissé vide, il garde l'actuel **seulement pour la même destination** : changer de serveur d'envoi, de port, d'identifiant ou de client Google oblige à le ressaisir | décision 24 | ✅ L8 (`prepareSave`, domaine pur testé) | L8 |
| CFG-4 | Boutons de vérification : e-mail de test vers l'adresse de CNX ; clé OpenAI ou Anthropic (un jeton : distingue clé refusée, crédit épuisé, service saturé) ; quota SerpApi ; compte de service Google | demande du 30/11 | ✅ L8 (`lib/settings/checks.ts`) | L8 |
| CFG-5 | « Revenir à la valeur du serveur » (modale de confirmation) ; changer de client Google demande confirmation, chaque site devant être reconnecté | décision 25 | ✅ L8 | L8 |
| CFG-6 | Le moteur lit la valeur en vigueur à chaque appel (cache d'une minute vidé à l'enregistrement, partagé par les routes et le planificateur) : rien à redémarrer ni à redéployer | décision 25 | ✅ L8 (`lib/settings/store.ts`) | L8 |

### IDX — Demander l'indexation automatiquement (L10, demandé le 05/12)

Google n'a pas d'API pour le bouton « Demander l'indexation ». Le moteur le clique lui-même, dans un Chrome
connecté au compte Google principal du propriétaire. Essai du 05/12 sur cnx-solutions.fr : 5 demandes sur 5
acceptées (« Indexing requested »), 12 à 18 s chacune, sans captcha.

| ID | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| IDX-1 | Les pages que Google n'a **jamais explorées** reçoivent « Demander l'indexation », cliqué dans Search Console via le lien d'inspection que l'API a rendu (`page_indexing.inspection_link`) | demande du 05/12, décisions 28, 29 | ✅ L10a (tâche, migration 029) ; L10b (conteneur) | L10 |
| IDX-2 | Rythme : trois passages par jour (10 h, 14 h, 17 h 30, chacun décalé de 0 à 20 min), **une** demande par site et par passage, **3 par site et par jour** au plus, 20 à 45 s entre deux demandes, une même page au plus une fois tous les 14 jours | décisions 30, 31 | ✅ L10a (`lib/indexing/request.ts`) | L10 |
| IDX-3 | Quota de Google atteint sur une propriété : ce site attend 24 h, les autres continuent | demande du 05/12 | ✅ L10a | L10 |
| IDX-4 | Session Google perdue, captcha ou vérification d'identité : **tout s'arrête**, sur tous les sites, jusqu'à ce qu'une personne se reconnecte et relance ; jamais de nouvel essai automatique | décision 28 | ✅ L10a (arrêt, `index_request_session`) ; L10c (bandeau, « Reprendre ») | L10 |
| IDX-5 | Conteneur `indexer` : Chrome et Playwright, **une seule action** HTTP derrière un jeton, sur le réseau Docker seulement ; session conservée sur le VPS seulement (dossier 700) ; mode « connexion » joignable par tunnel SSH uniquement | décision 32 | ✅ L10b (`indexer/`, compose, CI ; essai de bout en bout le 05/12 : « requested » en 17 à 20 s) | L10b |
| IDX-6 | Écran Indexation : date de la demande sur chaque page, état de la session Google, bouton « Reprendre » (modale de confirmation) et marche à suivre pour se reconnecter | décision 28 | ✅ L10c (`IndexingStatus.tsx`, `POST /api/indexing/session`) | L10c |
| IDX-7 | Une page **supprimée** (404, 410) ou **marquée « noindex »** ne se demande pas : l'outil l'ouvre d'abord, l'écarte 14 jours et prend la suivante. Une demande que Google refuse (« Indexing request rejected ») vaut la même réponse, lue aussitôt au lieu d'être attendue 5 min et redemandée chaque jour | demande du 26/12 : les 8 demandes de l'après-midi refusées, dont un panier et des pages en 404 | ✅ (`lib/indexing/page-door.ts`, `indexer/src/screen.ts`) | — |

### GEN — Une page refusée l'est pour une vraie raison (L11, demandé le 08/12)

Les refus du 07 et du 08/12 relus un par un : trois viennent du code, pas du modèle.

| ID | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| GEN-1 | Le contrôle ne compare **jamais une page à elle-même** : la génération contrôlée (par son identifiant) sort de l'inventaire, en création comme en mise à jour. Le contrôle de la tâche de publication ne passe pas d'intention, retrouve la page dans l'inventaire du site et la juge doublon d'elle-même | refus du 07/12 (page coiffeur Flowyne) ; `lib/pipeline/index.ts:571` (`isComparable`), `lib/scheduler/cron.ts:1201` | ✅ L11 (#64) | L11 |
| GEN-2 | Aucun **lien vide** publié : un lien externe proposé par le modèle sans adresse http(s) valide ou sans texte est écarté avant la mise en page, et le journal le dit | refus « lien vide » du 07–08/12 ; `lib/seo/smart-linking.ts:195` | ✅ L11 (#64) | L11 |
| GEN-3 | La **longueur visée** se mesure sur le texte principal des concurrents (sans menus, en-tête, pied de page ni barres latérales), bornée par type de page ; l'estimation du modèle de planification ne l'emporte plus ; refus sous **70 %** de la cible (85 % aujourd'hui) — § 3.9 | refus du 07–08/12 (2 800 à 3 500 mots visés, ≈ 1 700 écrits) ; décision 34 ; `lib/analyzer/crawler.ts:457`, `lib/planning/brief-plan.ts:1495`, `lib/pipeline/word-count.ts:104` | ✅ L11 (#64) | L11 |
| GEN-4 | Plus d'appel à l'**API Google Indexing** à la publication : Google la réserve aux offres d'emploi et aux diffusions en direct. IndexNow et « Demander l'indexation » (L10) restent. Le compte de service Google ne sert plus qu'au bouton « Vérifier » des Paramètres : l'inspection d'URL passe par la connexion Search Console (OAuth), pas par lui | audit du 08/12 ; `lib/seo/indexing.ts:44`, appelée par `lib/publishing/record.ts:120` | ✅ L11 (#64) | L11 |
| GEN-5 | Une page dont le **contrôle plante** n'est plus publiée sans contrôle, ni à la rédaction (`cron.ts:1737` : la page brute partait en ligne) ni juste avant la publication (`cron.ts:1208` : « publishing unchecked ») : elle reste rédigée, avec la cause, et le passage suivant la reprend | audit du 08/12 | ✅ L11 (#64) | L11 |

### SERP — Ce que les gens cherchent, dans chaque page (L12, demandé le 08/12)

Aujourd'hui, le moteur lit Google et les suggestions de Google et Bing une fois par plan, pour choisir les sujets.
Ce domaine lit, pour **chaque page** et juste avant sa rédaction, ce que Google et Bing montrent sur **son** mot-clé,
le donne au rédacteur, puis vérifie qu'il en a tenu compte.

| ID | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| SERP-1 | **Fiche de recherche** d'une page, lue juste avant sa rédaction, sur son mot-clé final et sa ville : pages de résultats Google et Bing (SerpApi) — questions « Autres questions posées », recherches associées, 10 premiers résultats — ; suggestions de saisie Google et Bing ; texte principal des 5 premiers concurrents — § 3.10 | demande du 08/12, décisions 33, 36 | 🟡 les sources existent (`lib/serp/fetch.ts`, `suggest.ts`, `evidence.ts`), mais par plan et pour Google seul | L12a |
| SERP-2 | Lectures en cache 7 jours par requête, langue **et moteur** (migration `030`) : une relance ou une page voisine sur la même requête ne coûte rien | — | 🟡 cache Google seul (`lib/serp/cache.ts`) | L12a |
| SERP-3 | **Vocabulaire du top** : les termes d'un à trois mots présents dans le texte principal d'au moins 3 des 5 concurrents, comme les « mots-clés recommandés » de Semrush ; sans mots vides, noms de villes ni marques des concurrents | pratique Semrush (SEO Writing Assistant) | ❌ | L12a |
| SERP-4 | **Consigne de rédaction** « Ce que les gens cherchent » : les questions à couvrir (chacune devient un titre ou une entrée de FAQ, la réponse en tête de section), les recherches associées comme sous-thèmes, le vocabulaire à employer naturellement ; la FAQ part des vraies questions avant d'en inventer. Le rédacteur rend, pour chaque question, le titre qui y répond ou le motif de l'écart — § 3.11 | demande du 08/12 | ❌ (seule la trame du plan arrive : `lib/ai/page-types.ts:647`) | L12a |
| SERP-5 | **Contrôle de couverture** : chaque question est couverte ou écartée avec un motif ; seuil de départ, 2/3 couvertes — § 3.11. **Observé** pendant un cycle complet : mesuré, journalisé, affiché, jamais un refus | décision 35 | ❌ | L12b |
| SERP-6 | **Révision ciblée** : une page sous le plancher de longueur, ou sous le seuil de couverture une fois la règle bloquante, reçoit seulement les sections manquantes, insérées à leur place ; le reste ne bouge pas. Doublon, titre ou méta trop proches : réécriture complète, comme aujourd'hui — § 3.12 | décision 37 | ❌ (réécriture complète : `buildRevisionBlock`) | L12b |
| SERP-7 | **Écran de la page** (Publication) : la fiche de recherche (questions et recherches associées de Google et de Bing, vocabulaire, date de lecture) et la couverture (« 5 questions sur 6 traitées », chaque question et son titre, les écarts et leur motif) | demande du 08/12 | ❌ (le plan montre déjà « Ce que les gens tapent » : `components/PlanBriefList.tsx:403`) | L12c |
| SERP-8 | Après un cycle complet observé : seuil réglé sur les chiffres relevés, puis la couverture **fait refuser** et déclenche la révision ciblée | décision 35 | ❌ | L12d |

### REP — Un sujet déjà pris change de sujet, le créneau livre sa page (L13, demandé le 11/12)

Le 11/12, deux créneaux de la campagne « leads artisans » finissent refusés : `CANNIBALIZATION` (même requête que
`/obtenir-leads-travaux-qualifies`, 68 %) après 2 tentatives, `TITLE_NEAR_DUPLICATE` (titre de
`/generation-leads-artisans-strategies`, 85 %) après 3. Un sujet déjà couvert ne se corrige pas en réécrivant : chaque
tentative garde le même mot-clé. Le créneau restait en échec, sans page ; « Relancer » rejouait le même sujet.
Demande du propriétaire : « rejeté ne veut pas dire jeter à la poubelle, il faut livrer une page ».

| ID | Fonctionnalité | Source | État | Lot |
|---|---|---|---|---|
| REP-1 | Un refus dont un motif dit « sujet pris » (même requête, titre ou description quasi identiques, adresse occupée) **change le sujet du créneau** au lieu de le laisser en échec : la page refusée reste stockée, le créneau repart « prévu » sur une requête libre, le passage suivant l'écrit — § 3.13 | demande du 11/12 ; décision 42 | ✅ L13 (`lib/planning/replacement.ts`, migration `032`) | L13 |
| REP-2 | Les requêtes candidates, toutes déjà lues : Search Console (demande sans page), la fiche de recherche de la page refusée (recherches associées, suggestions), les suggestions du plan, puis les questions. Chacune passe les gardes du plan avant qu'un brief soit payé | demande du 11/12 | ✅ L13 (`lib/planning/replacement-subject.ts`) | L13 |
| REP-3 | **Contrôle avant rédaction** : le mot-clé du brief est revérifié contre l'inventaire du moment ; un sujet déjà couvert change de sujet avant la première génération | décision 43 | ✅ L13 | L13 |
| REP-4 | Calendrier et plan disent le remplacement : « Sujet remplacé », l'ancien sujet, la page qui le couvrait, la nouvelle requête | demande du 11/12 | ✅ L13 (`CalendarView.tsx`, `PlanBriefList.tsx`) | L13 |

---

## 3. Règles métier

### 3.1 Le verdict d'une demande — domaine pur, testé

Il vit dans `src/core/domain/keyword-requests/`, sans import de Supabase, de Next ni du modèle, comme
`src/core/domain/existing/action.ts` dont il réutilise la décision. **L'ordre des règles est la politique** :

| # | Règle | Verdict | Ce que voit le client |
|---|---|---|---|
| 1 | Format invalide (vide, > 80 caractères, > 8 mots, URL) | refusée **à la saisie**, jamais stockée | erreur sous le champ |
| 2 | Même mot-clé normalisé qu'une demande ouverte du même site | rattachée à la demande existante | « Vous l'avez déjà demandé le JJ/MM » |
| 3 | Déjà visé par un brief du cycle en cours (mot-clé principal ou secondaire) | `scheduled`, liée à ce brief | « Déjà prévue le JJ/MM » |
| 4 | Requête déjà gagnée (Search Console : position ≤ 3 et ≥ 30 impressions, `blockedQueries`) | `covered` | « Votre site est déjà en position N sur cette recherche » + lien |
| 5 | Déjà portée par une page du site (`decideEditorialAction` ≠ `create` : position 5-20, cannibalisation, page vue non cliquée, identité éditoriale) | `covered` | « Cette page y répond déjà » + lien |
| 6 | Ville détectée hors des communes de la campagne, ou ville sur une campagne nationale | `review` | « À l'étude chez CNX : cette ville n'est pas encore dans votre zone » |
| 7 | Hors métier selon le modèle (`out`) ou incertain (`unsure`) | `review` | « À l'étude chez CNX » |
| 8 | Sinon : recevable → **placement** (§ 3.2) | `scheduled` ou `deferred` | « Prévue le JJ/MM » ou « Gardée pour la période suivante » |

Principes, repris du moteur existant :

- **Une mesure bat une ressemblance** (règles 4-5 avant 6-7), comme dans `decideEditorialAction`.
- **Aucune mise à jour de page** (décision du propriétaire du 17/10/2026) : une demande déjà couverte ne réécrit
  rien et n'ouvre pas une page concurrente. L'opérateur peut forcer un *angle distinct* depuis sa console.
- **Jamais de refus sur la seule opinion du modèle** : un « hors métier » part à l'opérateur, il n'est pas refusé.
- **Une donnée absente n'est pas une donnée à zéro** : sans Search Console, les règles 4-5 ne valent que par
  l'identité éditoriale et le verdict porte `WITHOUT_SEARCH_CONSOLE`, comme aujourd'hui.
- **Chaque verdict porte ses motifs en clair et ses preuves** (adresse de page, position, date) : c'est ce que lit
  le client, et ce que l'opérateur relit avant d'arbitrer.

Le jugement « hors métier » (règle 7) est le seul appel au modèle de l'analyse : un JSON court
(`fit: in | out | unsure`, service reconnu, ville détectée, intention, motif en français), sur un petit modèle. La
détection de ville se fait **d'abord** de façon déterministe contre `lib/geo/communes.ts`.

### 3.2 Le placement : période en cours ou suivante

Une demande recevable entre dans le **cycle en cours** si les quatre conditions tiennent, sinon elle est gardée
pour le suivant (`deferred`) :

1. un cycle est `executing` et se termine dans **3 jours ou plus** ;
2. il reste un **créneau remplaçable** : statut `planned`, date ≥ J+2, brief de type autre que `pillar`, qui n'est
   pas lui-même issu d'une demande ;
3. le **quota** du cycle n'est pas atteint : au plus **un tiers** des créneaux du cycle (au moins un) viennent de
   demandes client (décision 4) ;
4. la demande est jugée comme tout sujet, avant de payer un brief (`decideRequest`, depuis M5b) : aucune page du
   site ni du cycle ne répond déjà à cette recherche, et son adresse est libre. Sinon elle passe en `covered` avec
   le motif.

Choix du créneau remplacé : avec une date souhaitée, le dernier créneau remplaçable **avant** cette date ; sinon,
le créneau de **plus basse priorité**, le plus tôt à priorité égale. On **remplace**, on n'ajoute pas
(décision 5) : le volume, la fréquence promise et le coût du cycle restent ceux de la campagne. Un pilier n'est
jamais remplacé, parce que les pages enfants s'y relient.

Ordre de consommation au cycle suivant : date souhaitée la plus proche d'abord, puis ancienneté (FIFO). Même
quota d'un tiers ; le surplus attend le cycle d'après.

### 3.3 Cycle de vie d'une demande

Une machine à états dans le domaine, dont chaque transition est testée.

| Statut (`status`) | Client | Opérateur | Suites possibles |
|---|---|---|---|
| `received` | Reçue — analyse en cours | Reçue | `scheduled`, `deferred`, `covered`, `review`, `withdrawn` |
| `review` | À l'étude chez CNX | À examiner | `scheduled`, `deferred`, `declined`, `withdrawn` |
| `deferred` | Gardée pour la période suivante | Reportée | `scheduled`, `covered` (brief écarté par les gardes du plan, L4b), `review` (après 3 cycles), `withdrawn` |
| `scheduled` | Prévue le JJ/MM | Planifiée (cycle n, créneau du JJ/MM) | `in_production`, `published` et `review` (production courte, vue entre deux passages, L4b), `deferred` (créneau remplacé ou plan annulé), `withdrawn` |
| `in_production` | En rédaction | En génération / publication | `published`, `review` (échec) |
| `published` | En ligne — voir la page | Publiée | — |
| `covered` | Déjà couverte — voir la page | Couverte | `scheduled`, `deferred` (rouverte par l'opérateur) |
| `declined` | Non retenue — motif | Refusée (motif **obligatoire**, montré au client) | rouverte par l'opérateur |
| `withdrawn` | Retirée | Retirée par le client | — |

Le mot « refusé » n'apparaît jamais côté client : il lit ce que le moteur a constaté et ce qui va se passer.

**L'arbitrage de CNX (L5a, `src/core/domain/keyword-requests/arbitration.ts`)** — quatre gestes, chacun permis
seulement depuis les statuts du tableau ci-dessus, et écrit seulement si la demande est encore dans le statut que
la console a vu :

| Geste | Depuis | Vers | Ce qui se passe |
|---|---|---|---|
| Intégrer | `review`, `deferred`, `covered` | `deferred` marquée « intégration demandée » | la tâche des demandes (2 min) tente le cycle en cours (§ 3.2) ; sans place, la demande reste en tête du prochain plan, la raison écrite pour CNX |
| Reporter | `review`, `covered` | `deferred` | le prochain plan la prend en premier |
| Refuser | `review` | `declined` | motif **obligatoire** (10 à 500 caractères), montré tel quel au client |
| Rouvrir | `declined` | `review` | de nouveau à examiner |

Écarts assumés : « intégrer » ne rédige pas le brief dans le clic de l'opérateur — un appel au modèle de 10 à
30 s n'a pas sa place dans une requête HTTP ; la console montre « le moteur cherche une place » et se relit toutes
les 10 s jusqu'à la réponse. Une demande sans campagne (site qui n'en avait pas à son arrivée) reçoit celle du site
au moment où CNX l'intègre ou la reporte, et le geste est refusé si le site n'en a toujours pas.

### 3.4 Intégrer au cycle en cours sans course avec le planificateur

`cycle_plans.plan_data` est un tableau JSONB réécrit en entier, et la tâche principale (toutes les 15 min)
réclame des créneaux pendant ce temps. Une lecture-modification-écriture depuis Node perdrait une écriture.

Garantie : une **fonction SQL** `swap_plan_item(plan_id, old_item_id, new_item, slot_id)` fait tout dans une
transaction : verrou `FOR UPDATE` sur le plan **et** le créneau, vérification que le créneau est toujours
`planned`, remplacement de l'item dans le JSONB, mise à jour du créneau (`target_keyword`, `target_city`,
`plan_item_id`). Si le créneau a été réclamé entre-temps, elle renvoie `false` et le service essaie le créneau
suivant, puis reporte la demande. Migration idempotente (`CREATE OR REPLACE FUNCTION`).

Le brief d'une demande est rédigé par **la même** fonction que les briefs d'un plan : `writeBriefs` est extraite
pour accepter un seul sujet (`writeBriefForSubject`), sans copie de prompt.

**Fait au L4a** : `generateBriefPlanWithSignals` se compose désormais de `loadPlanningKnowledge` (l'existant, Search
Console, SERP et suggestions, lus une fois) et de `writePlanBriefs` (le modèle pour les sujets à écrire, puis les
gardes de `normalizeBriefs`). Un brief seul s'écrira `writePlanBriefs(knowledge, [sujet])`. Comportement inchangé,
verrouillé par `lib/planning/brief-plan.flow.test.ts` : le plan entier, modèle et inventaire simulés, prompt et
briefs figés avant l'extraction. **Depuis M5b** (« mot-clé d'abord ») le plan part des sujets validés de la
campagne : `planPages` donne les jours, `decideRequest` juge une demande, `writePlanBriefs` écrit les briefs.

**Fait au L4c** : `swap_plan_item(plan, créneau, ancien item, nouvel item, demande, motifs)` prend aussi **la
demande**, verrouillée en premier (l'ordre du retrait de la 025 : demande, puis le reste) et passée « prévue »
dans la même transaction. Sans elle, un client qui retire sa demande pendant la rédaction du brief laisserait un
créneau à une demande retirée. La fonction refuse aussi, d'elle-même, un pilier et un item qu'une demande « déjà
prévue » désigne (règle 3) : cette demande le perdrait de vue. Le brief est rédigé contre la connaissance du site
**plus** les briefs du cycle en cours (adresses prises, mots-clés portés), pour n'en concurrencer aucun.

### 3.5 Consommer les demandes au cycle suivant

`generateBriefPlan` lit les demandes en attente : les premiers jours du calendrier prennent leurs mots-clés
**avant** les sujets validés de la campagne (la rotation de `campaign.keywords` jusqu'à M5b), et chaque brief porte
`client_request_id`. Les **deux** chemins passent par cette fonction — plan manuel (`POST /api/campaigns/[id]/plan`)
et renouvellement automatique (`endCycleAndStartNew`) — donc aucun ne peut oublier les demandes.

Un plan manuel naît `draft` : les demandes ne passent `scheduled` qu'à sa confirmation (`startCycle`), et
reviennent `deferred` s'il est annulé.

### 3.6 De la publication au client

Quand une génération issue d'un brief `client_request_id` est publiée (`lib/publishing/record.ts`), la demande
passe `published` avec l'adresse. Un échec ou un refus de publication la renvoie `review` avec le motif : c'est à
l'opérateur de décider, pas au client de deviner.

### 3.7 Cloisonnement et données exposées

- Toute lecture côté client passe par **un seul** module (`lib/client-space/scope.ts`) qui résout, depuis la
  session, les sites du client (membre non révoqué). Aucune route n'accepte un identifiant de site sans vérifier
  qu'il en fait partie ; un site hors périmètre répond **404**, pour ne pas confirmer qu'il existe.
- **Aucun `select('*')` sur `sites`** : la table porte `wp_app_password` et `github_token`. Les objets envoyés au
  client sont des DTO à colonnes listées, testés pour ne contenir aucun secret.
- Le client ne voit jamais : modèle, coût, prompt, SERP brute, erreur technique (message générique côté client,
  détail dans les journaux opérateur).

### 3.8 Plafonds

| Plafond | Valeur | Pourquoi |
|---|---|---|
| Mots-clés par envoi | 10 | un envoi reste lisible et analysable en un passage |
| Demandes ouvertes par site | 30 | au-delà, c'est une stratégie à reprendre avec CNX, pas une file |
| Envois par membre | 30 / heure | abus, coût du jugement par le modèle |
| Codes de connexion | 5 / 15 min par e-mail et par IP | force brute, quota d'e-mails |
| Codes saisis | 10 / 15 min par e-mail et par IP | un code à 6 chiffres se devine ; laisse la place aux fautes de frappe (ajouté au L1) |

Les valeurs sont des constantes nommées du domaine, modifiables en une ligne.

### 3.9 La longueur d'une page (GEN-3, décision 34)

1. **Mesure d'un concurrent** : les mots de son texte principal, c'est-à-dire la page sans `nav`, `header`,
   `footer`, `aside`, scripts ni styles — la découpe que l'extrait de l'inventaire fait déjà (`stripChrome`,
   `lib/analyzer/crawler.ts`). Le compte du corps entier reste pour l'inventaire du site, qui en dépend.
2. **Cible** = médiane des concurrents mesurés, bornée par type de page. Valeurs proposées, constantes nommées du
   domaine :

   | Type | Cible au moins | Cible au plus |
   |---|---|---|
   | Pilier | 1 200 | 2 500 |
   | Fille | 600 | 1 500 |
   | Comparatif, alternative | 800 | 1 800 |
   | Pack local | 500 | 1 200 |

3. **D'où vient la médiane** : au L11, de la requête racine du plan la plus proche du sujet ; l'estimation du modèle
   de planification est ramenée dans ces bornes, et à 120 % de cette médiane au plus. Dès le L12a, de la fiche de
   recherche de la page elle-même, sur son propre mot-clé.
4. **Sans mesure** (aucun concurrent lisible) : longueur de la campagne × multiplicateur du type (règle actuelle,
   `resolveGenerationLength`), dans les mêmes bornes.
5. **Refus sous 70 %** de la cible (`MIN_LENGTH_RATIO`, 0,85 aujourd'hui). Au-dessus de 150 %, rien ne change.
   Google ne fixe aucune longueur : le plancher sert à écarter une page manifestement incomplète, pas à imposer un
   volume.

### 3.10 La fiche de recherche d'une page (SERP-1 à SERP-3, décisions 33, 36)

- **Quand** : dans la rédaction d'une page, juste avant l'appel au modèle. Pour une page planifiée, une demande de
  client et une relance (IA-5) : un seul endroit, toujours sur ce qui va être écrit.
- **Sur quoi** : le `target_keyword` du brief, avec la ville **de la page** quand la campagne est locale et que le
  mot-clé ne la contient pas. Même règle que `rootQueries`, mais avec la ville de la page et non la première commune.
- **Ce qui est lu** : une recherche Google (SerpApi, payante), et une recherche Bing **seulement si Google n'a pas
  répondu** (depuis le 23/12 : Bing ne rendait ni question ni recherche associée) ; les suggestions de Google et
  Bing (gratuites) ; les 5 premiers résultats Google hors site du client, explorés. Cache de 7 jours par requête, langue et moteur.
- **Ce qui entre dans la consigne**, plafonné par des constantes nommées : jusqu'à **6 questions** (Google d'abord,
  puis Bing, dédoublonnées sans casse ni accents), **8 recherches associées**, **15 termes** de vocabulaire,
  **8 suggestions**. Une question qui nomme une autre commune de la campagne est retirée avant la consigne ; depuis le
  23/12, celles qui ne concernent ni la page ni l'offre aussi (`lib/serp/question-filter.ts`, constat L12d) : la fiche
  les garde avec leur motif, et la couverture ne les compte pas.
- **Quand la lecture échoue** (clé absente, quota épuisé, panne, réponse vide) : la page s'écrit comme aujourd'hui,
  sans bloc ni contrôle de couverture, et la fiche porte la cause, que l'écran montre. **Une page n'est jamais bloquée
  parce que Google ou Bing n'ont pas répondu.**
- **Où elle vit** : `generations.page_payload.searchResearch` (JSON). La page garde la preuve de ce qu'on lui a
  demandé, et l'écran la lit sans nouvelle lecture.

### 3.11 La couverture des questions (SERP-4, SERP-5, SERP-8, décision 35)

- Le rédacteur rend, dans sa réponse JSON, `questionCoverage` : pour chaque question de la consigne, soit le titre
  qui y répond, soit un motif d'écart (question hors sujet, autre ville, marque d'un concurrent, information que le
  site n'a pas).
- **Couverte** : le titre déclaré existe dans la page (H2, H3 ou question de FAQ), il partage au moins un mot
  significatif avec la question (mots vides, villes et nom du client retirés), et la section qui le suit compte au
  moins 40 mots (pour une FAQ : sa réponse).
- **Écartée** : un motif non vide. Une question ni couverte ni écartée compte comme **manquante**.
- **Seuil de départ** : au moins 2/3 des questions couvertes, et au plus 1/3 écartées. Moins de 3 questions lues :
  aucune règle (rien de significatif à mesurer).
- **Mode** : observé au premier cycle complet de chaque campagne en service (mesure, journal, écran, aucun refus) ;
  puis le L12d règle le seuil sur les chiffres relevés et rend la règle bloquante (décision 38). Fonctions pures du
  domaine, testées sans réseau.

### 3.12 La révision ciblée (SERP-6, décision 37)

- **Ce qui la déclenche** : une longueur sous le plancher (dès le L12b) ; une couverture sous le seuil (dès que la
  règle bloque, L12d). Doublon, titre ou méta trop proches, cannibalisation : réécriture complète, comme aujourd'hui
  (`buildRevisionBlock`).
- **Ce que reçoit le modèle** : la page entière et la liste des manques, en français et précise (« La question
  "Combien coûte… ?" n'a pas de section : ajoute un H2 qui y répond », « Il manque environ 400 mots : développe les
  sections X et Y »). Il rend seulement les sections à ajouter, chacune avec le titre après lequel l'insérer.
- **Ce qui suit** : les sections sont insérées à leur place (avant la FAQ si le titre est introuvable), puis la page
  repasse **tout** le contrôle, pas seulement le motif : une insertion peut créer un titre en double ou alourdir la
  densité du mot-clé.
- **Budget** : la révision ciblée compte comme une tentative, dans le budget actuel (deux de plus après la première,
  `cron.ts:1477`). Réponse inexploitable (JSON invalide, aucune section) : la tentative suivante est une réécriture
  complète.

### 3.13 Le sujet de remplacement (REP-1 à REP-4, décisions 42 à 44)

- **Ce qui le déclenche** : un refus dont au moins un motif est `CANNIBALIZATION`, `TITLE_NEAR_DUPLICATE`,
  `META_NEAR_DUPLICATE` ou `SLUG_COLLISION` (adresse occupée, avant rédaction comme après). Un refus sur la façon
  d'écrire (sources, structure, longueur) reste une réécriture, puis un échec à examiner, comme avant.
- **Avant rédaction** : le mot-clé du brief est comparé à l'inventaire lu par le créneau (mot-clé déclaré équivalent,
  ou titre qui le vise déjà). Pris : remplacement, sans ouvrir de génération. Aucune requête libre : la page s'écrit
  quand même, le contrôle d'après rédaction juge la page réelle et sa fiche de recherche offre d'autres requêtes.
- **Les requêtes**, dans cet ordre : Search Console (demande mesurée qu'aucune page ne sert, la plus vue d'abord) ;
  recherches associées puis suggestions de la fiche de la page refusée ; suggestions Google et Bing du plan ;
  questions « Autres questions posées ». Aucune recherche SerpApi pour choisir (la SERP des requêtes racines n'est pas
  relue).
- **Les gardes**, avant tout brief : 2 à 8 mots ; au moins un mot du métier (mots-clés et activité de la campagne,
  mots que deux pages du site emploient) ; ni le sujet abandonné ni un sujet déjà abandonné par ce créneau ; au plus
  la moitié de ses mots dans le titre de la page qui a bloqué (sinon le même titre revient) ; les gardes du plan
  (mot-clé du site, de Search Console ou du cycle, titre qui vise déjà la requête).
- **Le brief** est écrit par `writePlanBriefs`, comme ceux du plan, contre la page qui a bloqué (angle distinct) ;
  deux requêtes essayées au plus, donc deux briefs payés au plus. Il porte `replaced_subjects` : chaque sujet
  abandonné, pourquoi, quand.
- **L'écriture** : `replace_slot_subject` (032) remplace l'item du plan et met le créneau à jour en une transaction,
  sous verrou du plan puis du créneau ; seulement si le créneau est toujours dans l'état laissé (échoué sur la
  génération refusée, ou tout juste réclamé). « Relancer » entre-temps l'emporte. Un autre créneau du cycle qui vise
  exactement ce mot-clé : requête suivante. Un remplacement à la fois par campagne (file en mémoire : une seule
  instance).
- **Jamais** : le sujet d'une demande de client (c'est elle qui l'a demandé) ; plus de **deux** remplacements par
  créneau (décision 42) ; un créneau déjà en échec avant ce lot (décision 44).

---

## 4. Architecture

### 4.1 Pile

Inchangée : Next.js 16 (App Router, `proxy.ts`), React 19.2, TypeScript strict, Supabase (clé de service côté
serveur uniquement), `node-cron` dans le process, Node 22. Ajouts, en versions épinglées :

| Ajout | Pour | Décision |
|---|---|---|
| `@supabase/ssr` | session client en cookie `HttpOnly`, rafraîchie dans `proxy.ts` | 3 |
| `zod` | validation des entrées des nouvelles routes | 10 |
| Plus Jakarta Sans (`next/font/google`, auto-hébergée au build) | typographie CNX | UX-2 |

Le navigateur ne reçoit **aucune** clé Supabase : l'espace client parle à nos routes `/api/espace`, qui parlent à
Supabase. Le RLS (QA-1) est une défense en profondeur, pas le mécanisme de cloisonnement.

### 4.2 Couches et dossiers

Le projet a déjà ses couches : `src/core/domain` (pur), `lib/*` (services et accès aux données), `app/` (écrans
et routes). On les prolonge sans en inventer d'autres.

```
src/core/domain/keyword-requests/   normalize.ts · verdict.ts · placement.ts · lifecycle.ts  (+ *.test.ts)
lib/keyword-requests/                submit.ts · analyze.ts · schedule-current.ts · consume-next.ts
                                     operator-decide.ts · repository.ts · labels.ts (libellés FR)
lib/client-space/                    session.ts (Supabase SSR) · scope.ts (sites du membre) · dto.ts
lib/planning/brief-plan.ts           + writeBriefForSubject (extraite), + option clientRequests
lib/scheduler/cron.ts                + tâche 'keywordRequests' (*/2 min, runWithConcurrencyControl)
app/(espace)/espace/…                écrans client : accueil, demandes, pages, connexion
app/api/espace/…                     routes client minces : valider → cas d'usage → répondre
app/auth/callback/route.ts           retour du lien de connexion
app/(dashboard)/demandes/page.tsx    file opérateur (tous sites) + onglet « Demandes » d'un site
```

Les routes restent minces (≈ 20 lignes) ; aucune requête Supabase dans un composant ; aucune requête dans une
boucle (les verdicts d'un lot chargent inventaire, signaux et plan **une fois par site**).

### 4.3 Modèle de données

Migration `022_client_space.sql` :

```sql
clients          (id uuid pk, name text not null, created_at, updated_at)
client_members   (id uuid pk, client_id uuid fk→clients on delete cascade, user_id uuid unique,  -- auth.users
                  email text not null, last_login_at timestamptz, revoked_at timestamptz, created_at)
sites.client_id  uuid null fk→clients on delete set null              -- colonne nullable, aucun backfill requis
index : client_members(client_id), client_members(lower(email)) unique, sites(client_id)
RLS activé sur clients, client_members ; aucune politique
```

Migration `024_keyword_requests.sql` (la `023` est prise par les résultats Google du L2b ; `swap_plan_item`
passe dans la `026`, avec le L4c qui s'en sert — la `025` est prise par le L4b, ci-dessous) :

```sql
keyword_requests (
  id uuid pk, client_id uuid fk, site_id uuid fk, campaign_id uuid fk null,
  submitted_by uuid fk→client_members null,
  keyword text not null, keyword_normalized text not null, city text null,
  note text null, desired_by date null,
  status text not null check (status in ('received','review','deferred','scheduled','in_production',
                                         'published','covered','declined','withdrawn')),
  reason_code text null, reasons text[] not null default '{}', evidence jsonb not null default '[]',
  decided_by text null check (decided_by in ('engine','operator')), decided_at timestamptz null,
  cycle_plan_id uuid null, plan_item_id text null, scheduled_for date null,
  published_url text null, published_at timestamptz null,
  deferred_cycles int not null default 0,
  created_at, updated_at
)
index : (site_id, status), (campaign_id, status), (status, created_at), (client_id, created_at desc)
unique partiel : (site_id, keyword_normalized) where status in ('received','review','deferred','scheduled','in_production')
function submit_keyword_requests(...)  -- plafond et doublons sous verrou du site (ajout du L3)
function apply_keyword_verdicts(jsonb)  -- verdicts d'un lot, seulement sur les demandes `received` (ajout du L3)
RLS activé ; aucune politique
```

**Écarts assumés au L3** (26/11) :

- `keyword_normalized` est la **recherche** (mot-clé + ville quand le mot-clé ne la nomme pas) : « plombier » à
  Troyes et « plombier troyes » sont la même demande (règle 2).
- Règle 5 : avant `decideEditorialAction`, un **fait** — une page en ligne dont le mot-clé principal *est* la
  recherche la couvre, quelle que soit la fraîcheur de l'inventaire (une demande couverte ne réécrit rien).
  `decideEditorialAction` est ensuite appelé tel quel.
- Règle 4 : `GscPlanningSignals` porte désormais `wonQueries` (requête, page, position), la moitié « déjà gagnée »
  de `blockedQueries`, calculée au même seuil.
- Deux motifs « À l'étude » de plus : site **sans campagne** (`NO_CAMPAIGN`) et **avis du modèle indisponible**
  (`OPINION_UNAVAILABLE` : panne, crédit épuisé, réponse illisible). Jamais un refus, jamais une perte.
- La note du client (« pourquoi ») n'est **jamais** envoyée au modèle : seule la recherche, entre balises, est jugée.
- Une demande retirée date son retrait par `updated_at` (statut terminal), sans colonne de plus.

Migration `026_swap_plan_item.sql` (L4c) — `function swap_plan_item(...)`, voir § 3.4 ; rend `placed`,
`request_gone`, `plan_gone` ou `slot_taken` (le service essaie alors le créneau suivant, puis garde la demande).

Migration `025_keyword_request_progress.sql` (L4b) — aucune table, deux fonctions :

```sql
function advance_keyword_requests(jsonb)        -- les étapes d'un lot, chacune seulement si la demande est
                                                -- encore dans le statut attendu ; une clé absente garde sa colonne
function withdraw_keyword_request(site, id)     -- le retrait : écarte le créneau d'une demande planifiée dans la
                                                -- même transaction, refuse si le planificateur l'a déjà réclamé
```

**Écarts assumés au L4b** (26/11) :

- Le passage à `published` (§ 3.6) n'est pas branché dans `lib/publishing/record.ts` : la tâche des demandes
  (toutes les 2 min) lit le créneau de chaque demande planifiée et sa génération. Une page publiée par le
  planificateur, par la publication différée ou à la main depuis la console est vue de la même façon, et aucun
  chemin de publication n'est modifié. Le client l'apprend en 2 minutes au plus.
- Une demande passe `scheduled` au **démarrage** du plan (`startCycle`, renouvellement), jamais sur un brouillon ;
  le compte des cycles attendus se fait au même moment. Une demande envoyée après l'écriture du plan n'est pas
  comptée comme ayant attendu.
- Une demande prend le type « page enfant » (quand la campagne le planifie) : un local pack, une alternative ou un
  comparatif écrits sur une recherche libre du client donneraient des pages à contresens.
- Un nouveau cycle rend à la file les demandes de ses créneaux jamais produits (`scheduled → deferred`), avant de
  supprimer ces créneaux ; elles passent au plan d'après. Le suivi rattrape aussi un créneau disparu avec son plan.
- Retirer une demande planifiée écarte son créneau (statut `skipped`) : le cycle produit une page de moins plutôt
  qu'une page que le client a retirée. Un brief écrit pour une demande retirée pendant que le plan était un
  brouillon est écarté de la même façon au démarrage.
- Le créneau de la demande remplace un sujet de la rotation (premiers créneaux non piliers) : volume et coût du
  cycle inchangés.

Rien ne change dans `cycle_plans` ni `editorial_calendar` : `client_request_id` vit dans l'item JSONB du plan,
et le lien créneau → brief existe déjà (`editorial_calendar.plan_item_id`). L'historique des statuts tient dans
les colonnes horodatées ; une table d'événements n'est ajoutée que si l'audit le demande (YAGNI).

Migration `027_email_outbox.sql` (L7, KW-12) :

```
client_members   + email_opt_out_at timestamptz (null = abonné)
                 + unsubscribe_token uuid not null default gen_random_uuid() unique  -- le lien des e-mails
email_outbox     (id, kind 'client_request'|'operator_review', keyword_request_id fk on delete cascade,
                  request_status, dedupe_key unique  -- demande + statut : une seule annonce par statut
                  status 'pending'|'sent'|'skipped'|'failed', attempts, next_attempt_at, last_error,
                  sent_at, created_at)
déclencheur      AFTER UPDATE OF status ON keyword_requests : prévue, couverte, reportée, non retenue,
                 en ligne → client ; à examiner → CNX — dans la transaction du changement
```

RLS activé, aucune politique. Les destinataires se lisent **au moment d'envoyer** (un membre révoqué ou
désinscrit entre-temps ne reçoit rien) ; une nouvelle de plus d'un jour ou dépassée par un autre statut est
écartée, avec son motif dans `last_error`.

Migration `028_app_settings.sql` (L8, CFG-2) :

```
app_settings     (group_id text primary key  -- email | openai | anthropic | serpapi | google_oauth | google_indexing
                  payload text not null      -- les valeurs du groupe, chiffrées (AES-256-GCM, v1.<nonce>.<tag>.<chiffre>)
                  updated_at timestamptz)
```

RLS activé, aucune politique. Sans ligne, le `.env` du serveur s'applique au groupe ; la clé de chiffrement ne vit
que sur le serveur, jamais dans cette table ni dans l'écran.

Une migration s'écrit et se rejoue **d'abord en local** (remise à zéro, puis une seconde application pour prouver
son idempotence, puis `npm run test:db`), et ne s'applique en production qu'avant le merge de sa PR, comme
aujourd'hui. Ensuite : `node scripts/db-baseline.mjs` contre la production, puis `db/README.md`.

### 4.4 Identité et barrière

- **Opérateur** : inchangé en V1, HTTP Basic sur `APP_ACCESS_SECRET`, fermé par défaut, protection
  `Sec-Fetch-Site` sur les écritures.
- **Client** : Supabase Auth, OTP par e-mail, `shouldCreateUser: false` (seuls les invités reçoivent un code),
  invitation depuis la console. **Écart assumé au L1** : pas de `auth.admin.inviteUserByEmail` — un invité reste non confirmé, et une fois l'inscription coupée Supabase refuse de lui envoyer un code (vérifié en local le 26/11). L'invitation crée donc un compte **confirmé** (`auth.admin.createUser`) puis envoie le même e-mail de code que chaque connexion (`supabase/templates/code-connexion.html`). Révocation : `revoked_at`, puis blocage du compte Supabase (`ban_duration`), qui tue la session et coupe les codes. Cookies `HttpOnly`, `Secure`, `SameSite=Lax`.
- `proxy.ts` : `/espace`, `/api/espace`, `/auth` sont retirés du matcher Basic **par segment** (même forme
  `(?:/|$)` que l'exception du webhook), et reçoivent leur propre branche : rafraîchir la session, rediriger vers
  `/espace/connexion` sans session, refuser les écritures inter-sites. Le layout de l'espace et chaque route
  revérifient l'appartenance : trois contrôles, aucun ne suffit seul.
- Le chemin opérateur ne renvoie jamais de défi Basic sur `/espace` (sinon le navigateur du client afficherait la
  boîte de dialogue native).

### 4.5 Rendu

Server Components par défaut. Côté client seulement : le formulaire de demande (interface optimiste : la demande
apparaît aussitôt « Reçue — analyse en cours »), et un rafraîchissement toutes les 10 s **tant qu'une demande est
en analyse**, arrêté ensuite. Aucune donnée du client en cache partagé (`Cache-Control: no-store`, comme la
barrière actuelle).

### 4.6 Hébergement

Rien ne change : même image, même conteneur, même nginx, aucun vhost ajouté sur le VPS partagé. Côté Supabase
hébergé : URL du site et redirections vers `https://seo.cnx-solutions.fr/auth/callback`, SMTP personnalisé avec
l'expéditeur `contact@cnx-solutions.fr` (le compte SMTP du site CNX, dont les réglages vivent dans les variables
`SMTP_*` du serveur), modèles d'e-mail en français. Un client qui répond à un e-mail écrit donc à l'adresse de
contact de CNX : c'est voulu. La micro-coupure de ~10 s au déploiement touche désormais aussi les clients : déployer hors heures
ouvrées quand c'est possible.

### 4.7 Qualité et livraison

Chaque lot : une branche `feat/Lx-…`, une PR, la CI verte (`lint`, `typecheck`, `test`, et `test:db` dans son
job), les migrations appliquées en production **avant** le merge, la recette décrite dans la PR. Développement
**exclusivement** contre le Supabase local, jamais contre la production. Tests à chaque couche : domaine (verdict,
placement, cycle de vie, sans base), services (dépôt simulé), puis intégration contre le Supabase local (routes,
isolation, RLS, transaction), et le parcours complet en recette.

### 4.8 L'environnement local

| Élément | Choix |
|---|---|
| Outils | Docker Desktop (installé, à lancer) ; Supabase CLI à une version **épinglée dans `scripts/supabase.mjs`** (2.122.1), lancée par `npx`, même version sur le poste et en CI. Pas une `devDependency` : son postinstall téléchargerait le binaire à chaque build de l'image Docker |
| Services | API `127.0.0.1:54321` · Postgres `:54322` · Studio `:54323` · **Mailpit `:54324`**, qui reçoit les codes de connexion et les invitations : aucun SMTP en local |
| Schéma | Source unique inchangée : `db/000_baseline.sql` puis `src/adapters/infrastructure/database/migrations/*.sql`, appliqués par un script (`npm run db:local:reset`). **Aucun** `supabase/migrations/` : deux dossiers de migrations divergeraient à la première modification. `001` est écartée par son nom : la baseline la contient, elle n'est pas idempotente, et une migration jouée en production ne se modifie pas |
| Démonstration | `db/seed-local.sql` + création des membres par l'API d'administration locale : deux clients, trois sites **fictifs** (`*.test`, aucun identifiant WordPress ni jeton GitHub), campagnes **inactives**, un cycle en cours, des créneaux, des résultats Search Console, une demande dans chaque statut |
| `.env.local` | Pointe sur le local (URL et clés données par `npx supabase status`). Les accès à la production vivent dans un fichier séparé, ignoré par git, que seuls les scripts de migration lisent, et seulement avec `--prod` (décision 19) |
| Ce que le planificateur peut faire en local | Rien chez un vrai client : les sites de démonstration n'ont aucun identifiant de publication et les campagnes sont inactives. Une génération de test se lance à la main, et coûte des jetons d'IA réels |

### 4.9 L11 et L12 : ce qu'on garde, ce qu'on ajoute

| Élément | Garde | Ajoute |
|---|---|---|
| Domaine pur (`src/core/domain/serp/`, nouveau) | — | Cible de longueur (ses bornes sont posées au L11 dans `lib/pipeline/word-count.ts`) ; choix des questions, recherches et suggestions ; vocabulaire du top ; verdict de couverture. Sans réseau ni base, testé seul |
| `lib/serp/fetch.ts` | Client SerpApi, file d'attente, erreurs nommées | Paramètre `engine` (`google` · `bing`) ; lecture des `related_questions` et `related_searches` de Bing |
| `lib/serp/cache.ts` + migration `030` | 7 jours de fraîcheur, 90 de rétention | Colonne `engine` (`'google'` par défaut, les lignes existantes le restent) ; index unique `(query, locale, engine)` à la place de `(query, locale)` |
| `lib/serp/evidence.ts`, `lib/analyzer/crawler.ts` | Exploration des 5 premiers, médiane, sections communes | Mots du texte principal ; texte gardé **en mémoire** pour le vocabulaire, jamais en base |
| `lib/serp/research.ts` (nouveau, service) | — | Compose la fiche d'une page à partir des modules ci-dessus ; ne lève jamais d'erreur (§ 3.10) |
| `lib/ai/page-types.ts` | Brief, consignes de contrôle, réécriture pour doublon | Bloc « Ce que les gens cherchent » ; champ `questionCoverage` dans la réponse ; consigne de révision ciblée |
| `lib/pipeline/` | Mesure, maillage, contrôle, doublons | Inventaire sans la page contrôlée (GEN-1) ; liens vides écartés (GEN-2) ; plancher à 70 % (GEN-3) ; couverture observée puis bloquante (SERP-5, SERP-8) ; insertion des sections révisées (SERP-6) |
| `lib/scheduler/cron.ts` | Tentatives, refus enregistrés, file de publication | Fiche lue avant `generateSeoPage` ; contrôle planté → page gardée au lieu de publiée (GEN-5) |
| `lib/seo/indexing.ts` | IndexNow, notes de publication | Retrait de l'appel à l'API Google Indexing (GEN-4) ; la route `app/api/indexing` le perd aussi |
| `app/(dashboard)/sites/[id]/publication/GenerationPanel.tsx` | Le panneau de la page | Fiche de recherche et couverture (SERP-7), aux jetons CNX, sans jargon (« questions traitées », jamais « gate » ni « PAA ») |
| Données | `generations.page_payload` (JSON) | `searchResearch` et `questionCoverage` dans ce JSON ; aucune colonne (décision 39) |

**Écarts assumés au L11** (08/12) :

- Les bornes de longueur par type (`PAGE_LENGTH_BOUNDS`) vivent dans `lib/pipeline/word-count.ts`, à côté du
  plancher de 70 % : le plan, la rédaction et le contrôle les lisent déjà là. Le domaine `serp` du L12a les reprend.
- « Requête racine la plus proche » : celle qui partage le plus de mots avec le mot-clé et le titre du brief, villes
  exclues (même règle que les suggestions). Un brief qui n'en partage aucun garde sa longueur, ramenée dans les bornes.
- GEN-2 retire aussi les liens vides écrits dans le texte même (« # », lien sans texte), après le maillage, avec la
  même définition que la règle du contrôle qui les refuse.
- GEN-4 : le groupe « Identifiants Google » reste dans les Paramètres, son libellé dit qu'il ne sert plus à
  l'envoi des pages. Le retirer touche une dizaine de fichiers : lot à part, si on le décide.

**Écarts assumés au L12a** (08/12) :

- Sans page de résultats lue (clé absente, quota épuisé, panne), les **suggestions de saisie** entrent quand même dans
  la consigne, sous leur propre titre : elles sont gratuites et disent ce que les gens tapent. Ni questions ni
  couverture dans ce cas, comme prévu au § 3.10.
- Une recherche associée ou une suggestion est retirée quand elle nomme une autre commune de la campagne, comme une
  question, ou une ville et une marque hors campagne : Google écrit ses recherches associées avec leurs majuscules
  (« Couvreur Reims »), et un mot à majuscule qui n'est ni dans la requête ni un lieu de la campagne les signale. Elle
  reste si elle nomme aussi la ville de la page (« Tarif taxi Gare de Troyes »). Les questions, elles, restent au
  rédacteur, qui écarte avec un motif.
- Google muet et Bing lu : les premiers résultats de Bing servent de concurrents (longueur, vocabulaire).
- Une page de résultats est attendue **45 s** au plus par moteur, sans nouvel essai : au-delà, la page s'écrit sans.
- Le contrôle de longueur juge la page sur la longueur qu'on lui a demandée (`targetLength` de la page) avant celle
  du brief : une page écrite sur la médiane de ses propres concurrents serait sinon jugée sur l'estimation du plan.
- Vocabulaire (SERP-3) : les noms propres se repèrent à la majuscule (60 % au moins des emplois hors début de
  phrase) ; les mots du nom du client sont exclus un par un, sauf ceux de la requête ; un impératif (« téléchargez »)
  et une courte liste de mots passe-partout n'en sont pas ; un terme contenu dans un terme plus long employé par
  autant de pages n'est pas repris seul (« gratuit » derrière « devis gratuit »).
- L'index unique de `serp_snapshots` garde son nom (`idx_serp_snapshots_query_locale`), redéfini sur
  `(query, locale, engine)` : sous un autre nom, la 011 rejouée recréerait l'ancien index.
- `relevantSuggestions` passe du plan à `lib/serp/suggest.ts` : le plan et la fiche s'en servent, et le laisser dans
  le plan créait un cycle d'imports.

**Écarts assumés au L12b** (09/12) :

- **Couverture** (SERP-5) : une question que le rédacteur n'a pas déclarée, mais qu'un titre de la page reprend (même
  seuil de proximité que la lecture de sa réponse, 0,5), compte traitée : la consigne demandait d'en faire des titres,
  et la page ne perd pas sur un oubli de sa fiche. Un titre déclaré qui ne tient pas cède de même la place à un titre
  qui reprend la question. « Combien », « lequel » et leurs formes ne comptent pas comme mot partagé, pas plus que les
  villes de la campagne et le nom du client.
- La règle des 40 mots, réponse de FAQ comprise, est désormais **dite au rédacteur** dans le bloc « Ce que les gens
  cherchent » : il la découvrait au contrôle. Les réponses de FAQ en production font souvent 25 à 50 mots ; le cycle
  observé dira combien de questions tombent sur ce seul motif.
- Le verdict est rangé dans `page_payload.coverageCheck` (question par question : traitée et sous quel titre, écartée
  et pourquoi, manquante et pour quelle cause), à côté de `questionCoverage` qui reste la déclaration du rédacteur.
  L'écran du L12c le lit tel quel.
- **Révision ciblée** (SERP-6) : elle ne part que si **toutes** les raisons du refus sont des manques (longueur, et la
  couverture une fois bloquante). Une autre raison à côté, et c'est une réécriture complète, comme avant : une section
  ajoutée ne corrige ni un doublon ni un schéma cassé.
- Le modèle est dirigé vers les deux H2 les plus courts, hors FAQ, hors dernière section avant ou après la FAQ (l'appel
  à l'action) et **hors avis et témoignages** : plus de mots là, ce seraient des avis inventés.
- Les sections ajoutées perdent leurs liens (le texte reste) et ne peuvent ni ajouter de H1, ni toucher à la FAQ (ses
  questions doivent rester celles de `faqItems` et du schéma). Un H2 placé après un H3 va à la fin du H2 parent ; un
  titre introuvable, ou situé dans la FAQ, envoie la section avant la FAQ, ou à la fin sans FAQ. Une section sans
  titre H2/H3 en tête, de moins de 20 mots ou reprenant un titre existant est refusée, pas réparée.
- La révision part de la page **telle que le modèle l'a écrite** (avant maillage) : le pipeline la maille de nouveau,
  et un second bloc « À lire également » n'apparaît pas.
- Le code d'appel au modèle vit dans `lib/ai/section-revision.ts` plutôt que dans `page-types.ts` (1 270 lignes) ; la
  consigne système du rédacteur est partagée (`writerSystemPrompt`) pour que les ajouts aient sa voix.

**Recette du L12b** (09/12), sans clé d'IA locale ni Supabase local : le contrôle et la révision ciblée rejoués sur les
trois pages refusées pour leur longueur en production (lecture seule). Avec les bornes du L11, une seule le serait
encore (pilier à 69 %) ; la cible des deux autres a été relevée pour l'essai. Plan, consigne et insertion justes sur les
trois, le reste de la page inchangé au caractère près ; deux défauts trouvés et corrigés (l'appel à l'action proposé à
développer quand la FAQ est en dernier ; une section d'avis proposée). Non couvert : un vrai appel au modèle, et la
couverture sur de vraies pages, aucune n'ayant encore de fiche de recherche — le premier passage avec la fiche est le
10/12.

**Écarts assumés au L12c** (09/12) :

- L'« écran de la page » est la **ligne de la page** dans l'onglet Publication, sur ses quatre vues (à publier,
  refusées, publiées, flux de génération), là où se lit déjà la preuve d'un quasi-doublon : c'est là que la décision de
  publier se prend. Pas d'écran séparé.
- La ligne porte le chiffre (« 5 questions sur 6 traitées », vert au seuil, orange en dessous, gris sous 3 questions
  où la règle ne s'applique pas) ; la fiche est **repliée** sous « Ce que les gens cherchent » et lue à la première
  ouverture (`GET /api/generations/[id]/research`). Le flux ne transporte que la date et cinq chiffres, extraits par
  PostgREST de `page_payload` : 62 Ko sans eux, 70 Ko avec, mesuré sur 60 lignes de production.
- La liste des dix premières adresses n'est pas affichée : le rédacteur ne l'a jamais reçue. Chaque moteur dit s'il
  a été lu, et quand, ou pourquoi il ne l'a pas été (quota, blocage) ; une lecture en cache peut être plus ancienne que
  la page.
- Une page écrite avant le L12b montre les questions transmises, sans verdict ; avant le L12a, rien. Sous le seuil, en
  observation, la fiche dit que la règle ne bloque pas encore la publication.
- Les comptes affichés sont refaits sur les questions relues, jamais recopiés du jsonb : une fiche retouchée à la main
  ne peut pas afficher « 7 sur 6 ».

**Recette du L12c** (09/12), sans Supabase local : le composant rendu dans jsdom avec un serveur simulé (rien n'est lu
tant que la fiche est repliée, une seule lecture à la première ouverture, une erreur puis « Réessayer »), puis son HTML
sous les feuilles de style de l'outil à 375 px et à 1 100 px, sans défilement horizontal. Deux défauts trouvés et
corrigés : aucun repère d'ouverture (le `display: flex` du `<summary>` retire le triangle natif, remplacé par un
chevron) ; « Google et Bing lus le … » quand Bing n'avait pas pu l'être (devenu « recherche lue le … »). Les deux
projections PostgREST sont prouvées en CI contre la base locale (`db/generation-research.db.test.ts`). Non couvert :
de vraies pages — les premières avec une fiche arrivent le 10/12.

**Recette**, sur le Supabase local et le site de démonstration (aucun identifiant de publication) : une page de
chaque type rédigée à la main, avec une vraie clé SerpApi et une vraie clé d'IA — environ deux recherches et un
appel de modèle par page, coût réel. On vérifie la fiche (Google et Bing), la consigne envoyée, la couverture
rendue, une révision ciblée provoquée (cible relevée pour l'essai), puis l'écran à 375 px et à 1 440 px. Les
fonctions du domaine se testent sans réseau ; `fetch.ts` et `research.ts` contre des réponses SerpApi enregistrées.

---

## 5. Ce qu'il faut obtenir

| Élément | Pour quoi | Qui | Quand |
|---|---|---|---|
| Docker Desktop lancé sur le poste (le moteur Docker ne répondait pas le 25/11) | Supabase local | CNX | **L0** |
| Accès production sortis de `.env.local` vers le fichier réservé aux migrations (`--prod`) | `npm run dev` ne peut plus toucher la production | CNX, accompagné | **L0** |
| Réglages SMTP du site CNX (hôte, port, identifiant, mot de passe) reportés dans le SMTP personnalisé de **Supabase hébergé**, expéditeur `contact@cnx-solutions.fr` ; SPF, DKIM et DMARC du domaine vérifiés pour ce fournisseur | codes de connexion en production (le SMTP intégré de Supabase plafonne à quelques e-mails par heure), invitations, notifications | CNX | **L0** (une correction DNS se propage lentement) |
| Réglages Supabase Auth du projet hébergé : inscription publique **coupée** (Authentication > Sign In / Providers > « Allow new users to sign up » à off, fournisseur e-mail **laissé actif**), OTP 6 chiffres valable 1 h, Site URL `https://seo.cnx-solutions.fr`, modèle « Magic Link » = `supabase/templates/code-connexion.html` (objet « Votre code d'accès — CNX SEO Engine ») | ACC-2 | CNX (tableau de bord) | **avant le merge du L1** |
| Liste des premiers clients : nom, e-mail(s), site(s) | invitations, recette réelle | CNX | L2 |
| Variables du serveur pour les e-mails des demandes : `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` (le compte SMTP du site CNX, comme pour Supabase), `OPERATOR_EMAIL`, `APP_PUBLIC_URL` dans `/opt/seo-engine/.env` | KW-12 : sans elles, aucun e-mail ne part | CNX | L7 |
| `SETTINGS_ENCRYPTION_KEY` dans `/opt/seo-engine/.env` (`openssl rand -base64 32`), sauvegardée avec le reste du fichier | CFG-2 : sans elle, « Paramètres » montre mais n'enregistre rien ; perdue, les valeurs de l'écran deviennent illisibles et le serveur reprend la main | CNX | **L8**, avant le merge |
| Relecture des libellés de verdict et des textes de l'espace | ton CNX, aucune promesse intenable | CNX | L3 |
| Lien « Confidentialité » (traitement de l'e-mail des membres) sur cnx-solutions.fr | RGPD | CNX | L1 |
| Logo : `cnx-solutions/brand/logo/cnx-mark.svg` et lockups | UX-3 | disponible | L0 |
| **Une clé SerpApi** — constat du 08/12 : aucune n'est configurée (ni serveur, ni Paramètres) et aucune SERP n'a été lue depuis le 10/08, les plans sont donc construits sans mesure des concurrents — et un quota suffisant : deux recherches par page en plus des 5 du plan, soit environ 19 par cycle de 7 pages et par campagne, moins le cache | SERP-1 | CNX (« Vérifier » du groupe SerpApi dans Paramètres donne le restant) | avant le merge du L12a |
| Relevé, en lecture seule, des notes de publication en production (« API Indexing : … », `describeIndexingResult`) : l'API Google Indexing était-elle vraiment appelée, et que répondait-elle ? ✅ **Fait le 08/12** : elle était appelée et refusait (« Invalid keyData », la clé du compte de service est illisible) ; 4 des 36 dernières pages publiées portent cette note, la dernière le 08/12 à 08:01 | GEN-4, recette du L11 | Claude | L11 |
| Migration `030` appliquée en production juste avant le merge du L12a | SERP-2 | CNX, accompagné | L12a |

---

## 6. Découpage en lots

Ordonnés par **risque** (sécurité d'abord, planificateur ensuite), puis par **valeur pour le client**. Chaque lot
= une branche, une PR, une CI verte, sa Definition of Done et sa recette. Tailles indicatives en jours de travail.

| Lot | Contenu | Couvre | Dépend de | Taille |
|---|---|---|---|---|
| **L0** | **L0a ✅ #30** (local, tests, RLS) · **L0b ✅ #31** (peau CNX). Socle : **Supabase local** (CLI épinglée, `config.toml`, remise à zéro, démo, `test:db`, job CI) ; scripts de migration ciblant le local par défaut ; jetons CNX, polices, marque, composants de base rhabillés, modale de confirmation ; vérification RLS (+ activation si besoin) ; CLAUDE.md à jour. Peut se scinder en L0a (local et tests) / L0b (peau CNX) | UX-1 à UX-4, UX-9, UX-10 (bases), QA-1, QA-4, QA-6, QA-7 | — | L · 4 j |
| **L1** | Identité client : tables `clients`/`client_members`, `@supabase/ssr`, branche de `proxy.ts`, connexion par code, invitation et révocation depuis les Réglages d'un site, pages d'erreur ; tests d'isolation, limites de débit | ACC-1 à ACC-7, QA-2, QA-3 | L0 | ✅ L1 (#32) |
| **L2** | Espace client en lecture : coquille mobile, accueil, pages en ligne, prochaines pages, sélecteur de site, **résultats Google**. Se scinde en L2a (lecture) / L2b (résultats) si la PR grossit | ESP-1 à ESP-6 | L1 | ✅ L2a (#33), L2b (#34) |
| **L3** | Demandes, saisie et verdict : table, domaine (verdict, cycle de vie), tâche d'analyse, formulaire, liste et chronologie, retrait. Les demandes recevables sont **toutes** gardées pour la période suivante (pas encore d'insertion dans le cycle en cours) | KW-1 à KW-3, KW-5 (verdict), KW-6 à KW-9 | L2 | ✅ L3 (#35) |
| **L4** | Demandes dans le moteur, en trois PR : **L4a** (#37) extraction de la rédaction des briefs **sans changement de comportement** ; **L4b** (#38) consommation au plan suivant, report, suivi de production et retour de publication (migration `025`) ; **L4c** (#39) `swap_plan_item` (migration `026`) et placement dans le cycle en cours | KW-4, KW-5, KW-8, KW-11, KW-13 | L3 | ✅ L4a (#37), L4b (#38, migration 025), L4c (#39, migration 026) |
| **L5** | Console opérateur des demandes et coquille, en deux PR : **L5a** (#40) file, arbitrage, compteur dans le rail, onglet « Demandes » d'un site ; **L5b** (#41) rail et en-tête de site refaits (tiroir sous 1 024 px), glossaire | KW-10, UX-5, UX-6 | L3 | M · 3 j — ✅ L5a (#40), L5b (#41) |
| **L6** | Refonte des écrans opérateur, un par un : tableau de bord, vue d'ensemble, stratégie, calendrier, publication, performances, pages, réglages — styles en ligne retirés, états, mouvement, graphiques, écrans hérités. Peut se scinder en L6a / L6b | UX-6 à UX-12 | L0, L5 | L · 5-6 j — ✅ L6a à L6g (#42 à #48) : styles en ligne à zéro, écrans réparés sur téléphone, pages d’erreur, mouvement CNX, palette des graphiques revalidée |
| **L7** | E-mails : file d'envoi asynchrone traitée par le planificateur, modèles à la DA, désinscription des notifications | KW-12 | L3, SMTP | S · 2 j — ✅ L7 (#49), migration 027 |
| **L8** | Paramètres de l'outil : e-mails, clés d'IA, SerpApi et identifiants Google modifiables depuis l'outil, chiffrés en base, le serveur en secours, avec leurs boutons de vérification | CFG-1 à CFG-6 | L7 | S · 2 j — ✅ L8 (#51), migration 028 |
| **L9** | IA de secours : Claude prend le relais des tâches de fond quand OpenAI ne répond pas ; l'analyse faite sans IA le dit ; extraction des mots-clés réparée | IA-1 à IA-3 | L8 | S · 1 j — ✅ L9 (#53) |
| **L10** | Demande d'indexation automatique, en trois PR : **L10a** migration `029`, règles, tâche et cron, inactive tant que `INDEXER_URL` manque ; **L10b** conteneur `indexer` (Chrome, Playwright, une action HTTP, mode connexion par tunnel SSH), construit par la CI et ajouté au compose ; **L10c** écran Indexation (dates de demande, état de la session, « Reprendre ») | IDX-1 à IDX-6 | — | M · 3 j — ✅ L10a (#59, migration 029), L10b (#60), L10c (#61) |
| **L11** | Génération corrigée, une PR : jamais comparée à elle-même, liens vides écartés, longueur sur la médiane du texte principal (bornes, plancher 70 %), API Google Indexing retirée, page gardée quand le contrôle plante | GEN-1 à GEN-5 | — | S · 2-3 j — ✅ #64, en production le 08/12 |
| **L12a** | Fiche de recherche et consigne : Google et Bing sur le mot-clé final et la ville de la page (migration `030`), vocabulaire du top, bloc « Ce que les gens cherchent », couverture rendue par le rédacteur et rangée avec la page ; longueur calée sur les concurrents de la page | SERP-1 à SERP-4 | L11 | M · 3-4 j |
| **L12b** | Couverture contrôlée en mode observé ; révision ciblée (longueur dès maintenant, questions au L12d) | SERP-5, SERP-6 | L12a | M · 3 j |
| **L12c** | Écran de la page : fiche de recherche et couverture | SERP-7 | L12a | S · 1-2 j |
| **L12d** | Après un cycle complet observé (environ 14 jours) : chiffres relevés et joints à la PR, seuil ajusté, couverture bloquante | SERP-8 | L12b, L12c, un cycle | XS · ½ j |
| **L13** | Sujet de remplacement : contrôle avant rédaction, requêtes candidates et gardes, brief, migration `032`, calendrier et plan | REP-1 à REP-4 | L12a | M · 2 j |

**Après la V1** : relecture des pages par le client avant publication, connexion opérateur par compte (fin de la
barrière Basic), « voir comme le client » pour le support, mode sombre.

**Ce qu'on coupe si le délai serre** : L6 se livre par écran, dans l'ordre d'usage ; L7 attend (l'espace client
suffit à informer) ; l'envoi de plusieurs mots-clés d'un coup et la date souhaitée (KW-1) passent après la V1 ;
ESP-3 se réduit à une liste sans détail ; ESP-5 se réduit aux deux chiffres et à la courbe (les classements de
pages et de recherches attendent). Pour L11-L12 : le vocabulaire du top (SERP-3), le plus long à régler, passe
après ; L12c se réduit au chiffre « 5 questions sur 6 traitées », sans le détail.

**Ce qui ne se coupe jamais** : le cloisonnement et ses tests (ACC-3, QA-2) ; la vérification RLS (QA-1) ; la
barrière fermée par défaut ; la transaction de `swap_plan_item` ; l'instance unique ; le Supabase local et les
tests d'intégration (QA-6, QA-7) ; aucun secret ni jargon dans ce que voit le client ; le contraste AA. Pour
L11-L12 : aucune page publiée sans contrôle (GEN-5) ; une page jamais bloquée parce que Google ou Bing n'ont pas
répondu (§ 3.10) ; le cycle observé avant que la couverture fasse refuser (décision 35).

---

## 7. Décisions à prendre

Une recommandation non contestée s'applique par défaut. Une décision tranchée devient « ✅ … (décidé le JJ/MM) ».

| # | Question | Recommandation |
|---|---|---|
| 1 | Qui tranche : le moteur seul, ou CNX valide chaque demande ? | ✅ **Le moteur tranche** les cas nets (déjà prévue, déjà couverte, recevable) ; tout ce qui est ambigu (zone, métier) part à CNX ; CNX peut renverser n'importe quel verdict tant que la page n'est pas en rédaction (décidé le 25/11) |
| 2 | Que voit le client en V1 ? | ✅ Ses demandes, le suivi de sa campagne en lecture (période, pages prévues, pages en ligne) **et ses résultats Google** (ESP-5, dans le L2) (décidé le 25/11) |
| 3 | Comment le client se connecte-t-il ? | ✅ **Code à 6 chiffres par e-mail** (Supabase Auth, sans mot de passe), sur invitation seulement. Un code se tape sur le téléphone sans changer de navigateur, là où un lien s'ouvre souvent dans le navigateur de l'application de messagerie (décidé le 25/11) |
| 4 | Quelle part d'un cycle pour les demandes client ? | **Un tiers** des créneaux au plus ; le surplus attend le cycle suivant, sans perte |
| 5 | Une demande intégrée au cycle en cours remplace-t-elle une page prévue ou s'ajoute-t-elle ? | **Elle remplace** une page non entamée, hors pilier : volume, fréquence et coût du cycle inchangés |
| 6 | « Hors métier » : qui en juge ? | Un petit modèle rend un avis ; un avis `out` ou `unsure` envoie à CNX, jamais un refus automatique |
| 7 | La connexion de l'opérateur change-t-elle ? | **Non en V1** : la barrière Basic reste, elle est éprouvée ; un compte opérateur après la V1 |
| 8 | Où vit l'espace client ? | **Même domaine**, chemin `/espace` : aucun vhost ni certificat à ajouter sur le VPS partagé |
| 9 | CSS : Tailwind ou jetons + composants ? | **Jetons + composants**, la convention en place (`tokens.css`, `globals.css`, `ui.tsx`). Tailwind 4 est installé mais pratiquement inutilisé ; y migrer serait une réécriture sans valeur pour l'utilisateur |
| 10 | Validation des entrées | `zod` épinglé, pour les nouvelles routes ; les routes existantes ne sont pas réécrites |
| 11 | Mode sombre | Hors V1 ; le bloc sombre de `tokens.css` n'est plus maintenu, on le retire au L0 plutôt que de le laisser mentir |
| 12 | Nom affiché | **CNX SEO Engine** — le nom déjà montré sur le site et dans le film de présentation |
| 13 | Ordre : espace client d'abord, ou refonte complète d'abord ? | ✅ **Jetons CNX dès le L0** (tout le projet change de peau d'un coup), puis l'espace client (L1-L4), puis la refonte écran par écran (L5-L6) (décidé le 25/11) |
| 14 | Échéance de la V1 | À fixer. Sans date, l'ordre ci-dessus fait foi |
| 15 | Livraison de ces documents | Branche `docs/cadrage-espace-client` (créée depuis `main`), PR « docs: cadrage espace client » après validation |
| 16 | Où développer et tester ? | ✅ **Supabase en local** pour le développement, tous les tests et la recette ; la production n'est touchée que pour appliquer une migration avant un merge (décidé le 25/11) |
| 17 | Quel expéditeur pour les e-mails ? | ✅ **`contact@cnx-solutions.fr`**, par le compte SMTP du site CNX (décidé le 25/11) |
| 18 | Les tests d'intégration tournent-ils en CI ? | Oui, dans un **job séparé** de `ci.yml` (Supabase CLI + `supabase start` sur le runner, ~2 min), sur les PR seulement : le cloisonnement ne se vérifie pas qu'à la main. `deploy.yml` n'est pas alourdi, une PR n'est mergée que verte |
| 19 | Comment un script de migration atteint-il la production ? | ✅ Il vise le **local par défaut** ; la production exige `--prod=<ref-du-projet>`, lit `.env.prod-db` (ignoré par git, jamais chargé par Next.js, contrairement à `.env.production.local`) et refuse si la ref tapée n'est pas celle du fichier. `db-reset-data` refuse la production, `db-baseline` n'accepte qu'elle (appliqué au L0a, #30) |
| 20 | Quand le client reçoit-il un e-mail sur ses demandes ? | ✅ **À la réponse et à la mise en ligne** : prévue (avec sa date), déjà couverte, gardée pour la période suivante, non retenue (avec le motif) ; puis en ligne (avec le lien). Plusieurs nouvelles d'un même passage partent dans un seul e-mail (décidé le 28/11) |
| 21 | À qui part l'e-mail d'un client qui a plusieurs membres ? | ✅ **Au membre qui a envoyé la demande**, s'il a toujours accès et ne s'est pas désinscrit ; les autres voient tout dans l'espace (décidé le 28/11) |
| 22 | Où part l'alerte « une demande client est à examiner » ? | ✅ **`contact@cnx-solutions.fr`**, par la variable `OPERATOR_EMAIL` du serveur, modifiable sans redéployer (décidé le 28/11) |
| 23 | Que change-t-on depuis l'outil plutôt que dans le `.env` du serveur ? | ✅ **Les e-mails** (serveur d'envoi, expéditeur, adresse de CNX), **les clés OpenAI et Anthropic**, **la clé SerpApi**, **les identifiants Google** (connexion et indexation). Restent sur le serveur : l'accès à la base, le mot de passe de l'outil, la clé de chiffrement, l'adresse publique, la clé IndexNow, l'adresse de retour Google (décidé le 30/11) |
| 24 | Comment l'outil garde-t-il ces secrets ? | ✅ **Chiffrés en base**, clé sur le serveur seulement ; jamais réaffichés ; un secret ne part que vers la destination pour laquelle il a été saisi (décidé le 30/11, avec la décision 27) |
| 25 | Quand l'écran et le serveur ont chacun une valeur, laquelle l'emporte ? | ✅ **L'écran, le serveur en secours**, groupe par groupe et sans mélange ; « Revenir à la valeur du serveur » sur chaque groupe (décidé le 30/11) |
| 26 | « Le fournisseur d'IA » se choisit-il dans Paramètres ? | ✅ **Les clés seulement** : le modèle de rédaction reste choisi par campagne (décidé le 30/11). **Révisée le 30/11 (L9)** : les tâches de fond restent sur OpenAI, mais **Claude prend le relais** quand OpenAI ne peut pas répondre (clé absente, refusée, crédit épuisé) ; la mémoire des sites reste sur OpenAI, Anthropic n'ayant pas de fonction équivalente |
| 27 | Paramètres avant ou après les comptes opérateur ? | ✅ **Avant**, derrière la barrière actuelle, avec les protections de la décision 24 ; les comptes opérateur suivent (décidé le 30/11) |
| 28 | « Demander l'indexation » se fait-il automatiquement ? | ✅ **Oui**, par un Chrome piloté sur le VPS, connecté au **compte Google principal** du propriétaire (son choix). Révise le choix du 17/11 de s'en tenir à ce que Google offre par API. Au premier captcha ou à la première reconnexion demandée, tout s'arrête jusqu'à une reprise manuelle (décidé le 05/12) |
| 29 | Quelles pages ? | ✅ **Celles que Google n'a jamais explorées**, seulement : une page explorée puis écartée a été jugée sur son contenu, la redemander n'y change rien (décidé le 05/12) |
| 30 | Combien ? | ✅ **3 par site et par jour** au plus, une même page au plus une fois tous les 14 jours (décidé le 05/12) |
| 31 | Quand ? | ✅ **En journée, étalé** : 10 h, 14 h et 17 h 30, chaque passage décalé de 0 à 20 min, une demande par site et par passage (décidé le 05/12) |
| 32 | Où tourne Chrome ? | Dans un conteneur à part, `indexer`, qui n'expose qu'**une action** (« demander l'indexation de ce lien ») sur le réseau Docker, derrière un jeton : jamais le navigateur lui-même, connecté au compte Google principal. L'image de l'application ne grossit pas |
| 33 | Quand le moteur lit-il Google et Bing pour une page ? | ✅ **Juste avant la rédaction**, sur le mot-clé final et la ville de la page ; le plan garde ses 5 requêtes racines pour choisir les sujets (décidé le 08/12) |
| 34 | Comment fixer la longueur d'une page ? | ✅ **Médiane du texte principal des concurrents**, bornée par type de page, refus sous **70 %** de la cible (décidé le 08/12) |
| 35 | Une page qui ne couvre pas les questions réellement posées est-elle refusée ? | ✅ **Observée pendant un cycle complet, puis bloquante**, seuil réglé sur les chiffres relevés (décidé le 08/12) |
| 36 | Bing : suggestions seulement, ou aussi sa page de résultats ? | ✅ **Aussi sa page de résultats** (questions et recherches associées) : demandée le 08/12 (« Google, Bing ou autre »). Une recherche SerpApi de plus par page |
| 37 | Comment corriger une page refusée ? | ✅ **Réviser la seule partie en cause** (longueur, question non couverte) ; réécriture complète pour un doublon (décidé le 08/12) |
| 38 | La bascule de « observé » à « bloquant » : variable du serveur ou code ? | **Code** : une constante du domaine, changée par la PR du L12d, qui porte les chiffres du cycle observé. La variable `SEO_DUPLICATE_GATE` existe parce qu'un doublon devait pouvoir repasser en observation sans déployer ; ici la bascule est une décision unique, tracée dans l'historique |
| 39 | Où ranger la fiche de recherche et la couverture ? | Dans `generations.page_payload` (JSON) : aucune colonne, aucune autre migration que `030`. Une colonne viendra le jour où l'on voudra des statistiques de couverture par site |
| 40 | « Ou autre » : d'autres moteurs ou surfaces (aperçus IA de Google, autres moteurs) ? | **Pas dans ce chantier** : Google et Bing d'abord. Google indique que ses aperçus IA ne demandent rien de plus que les bonnes pratiques habituelles, que ce chantier renforce |
| 41 | Livraison de ces documents | Branche `docs/cadrage-L11-L12` (créée depuis `main` le 08/12), PR « docs: cadrage L11-L12 » après validation |
| 42 | Combien de fois un créneau change-t-il de sujet ? | ✅ **Deux fois au plus**, puis échec à examiner : sans plafond, un thème saturé paierait brief, recherche et génération en boucle (décidé le 11/12) |
| 43 | Revérifier le sujet avant de rédiger ? | ✅ **Oui**, sur l'inventaire déjà lu, sans autre coût : le refus du 11/12 à 11:34 a payé trois générations sur un sujet déjà couvert (décidé le 11/12) |
| 44 | Rattraper les créneaux déjà en échec ? | ✅ **Non** : le remplacement vaut pour les refus à venir ; un échec passé se relance à la main (décidé le 11/12) |

---

## 8. Risques

| Risque | Parade |
|---|---|
| Un client lit les données d'un autre (bug de cloisonnement) | Un seul module de portée, DTO à colonnes listées, test d'isolation par route, revue sécurité du L1 avant merge |
| Tables sans RLS alors que l'URL Supabase est publique | Script de vérification au L0 ; activer le RLS sans politique ne gêne rien, la clé de service le contourne |
| Course entre le planificateur et l'insertion d'une demande | `swap_plan_item` transactionnelle avec verrous ; créneau réclamé → créneau suivant, sinon report |
| Le planificateur, modifié, se met à mal planifier | Extraction de `writeBriefForSubject` dans une PR **sans changement de comportement**, couverte par les 1 283 tests existants ; la fonctionnalité vient ensuite |
| Double publication si quelqu'un « scale » l'application | Inchangé et rappelé : la nouvelle tâche vit dans le même cron ; instance unique (CLAUDE.md) |
| Le client attend une page qui ne vient pas | Chaque verdict dit ce qui va se passer et quand ; report sans perte ; au-delà de 3 cycles d'attente, CNX est alerté |
| Demandes en masse ou hors sujet | Plafonds (§ 3.8), arbitrage CNX, quota d'un tiers par cycle |
| Coût de l'analyse | Règles déterministes d'abord ; un seul petit appel de modèle par demande recevable ; le brief n'est rédigé que si la demande prend un créneau, dont la rédaction était déjà budgétée |
| Codes de connexion en spam ou bloqués par le quota Supabase | SMTP personnalisé, SPF/DKIM/DMARC configurés au L0 ; code, pas seulement lien |
| La refonte visuelle casse un écran opérateur | Noms de jetons et alias conservés ; captures avant/après de chaque écran au L0 ; refonte profonde par lots (L5, L6) |
| Le jargon interne fuit chez le client | Libellés client dans un module unique, DTO séparés, case de recette « aucun terme technique » |
| `npm run dev` ou un script touche la production par erreur | `.env.local` pointe sur le Supabase local ; les accès production ne sont lus que par les scripts de migration, avec `--prod` (décision 19) |
| Le schéma local diverge de la production | Le local se reconstruit **depuis** la baseline et les migrations ; la baseline se régénère après toute modification faite dans le tableau de bord (règle existante) ; `test:db` rejoue le tout en CI |
| Le Supabase local ne se comporte pas comme l'hébergé (version de Postgres, d'Auth) | CLI épinglée ; `major_version` de Postgres alignée sur la production dans `config.toml` ; recette finale de chaque lot touchant l'authentification vérifiée aussi en production, sur un compte de test |
| Docker arrêté : `test:db` échoue | Le script le dit en une ligne (« lancez Docker Desktop ») ; les 1 283 tests unitaires restent indépendants de toute base |
| Données de démonstration qui publieraient pour de vrai | Sites fictifs en `.test`, aucun identifiant de publication, campagnes inactives : le planificateur local n'a nulle part où écrire |
| Vitest échoue sous Git Bash quand le lecteur est en minuscule (`c:/…`) : 79 fichiers en échec, « Cannot read properties of undefined (reading 'config') » | Lancer les tests depuis PowerShell, ou `cd /C/laragon/...` ; noté dans CLAUDE.md |
| CLAUDE.md dit 889 tests, il y en a 1 283 | Corrigé avec ce cadrage |
| Quiconque a le mot de passe de l'outil change une clé ou détourne un secret vers un serveur à lui | Secrets jamais réaffichés ; un secret enregistré ne part que vers la destination pour laquelle il a été saisi, même pour une vérification ; requêtes venues d'un autre site refusées (`proxy.ts`) ; chaque enregistrement journalisé, sans valeur ; comptes opérateur ensuite (décision 27) |
| OpenAI sans crédit arrête les analyses et les plans de tous les sites (vu le 30/11) | Claude prend le relais des tâches de fond (IA-1) ; une analyse faite sans IA le dit et reste hors du plan (IA-2) ; « Vérifier la clé » dans Paramètres distingue clé refusée et crédit épuisé |
| La clé de chiffrement du serveur est perdue ou changée | Les valeurs de l'écran deviennent illisibles : le moteur reprend celles du serveur, l'écran le dit, on les ressaisit. La clé se sauvegarde avec le reste du `.env` |
| Un réglage changé n'est pas pris par le planificateur, qui tourne dans un autre graphe de modules | Le cache vit sur `globalThis`, partagé par les routes et le planificateur du même processus, vidé à l'enregistrement, et ne dure qu'une minute |
| Google vérifie ou restreint le compte principal : ses conditions interdisent l'usage automatisé de ses interfaces, et ce compte porte toutes les propriétés Search Console | Volume minime (3 par site et par jour), en journée, pauses de 20 à 45 s ; arrêt total au premier captcha ou à la première reconnexion demandée, sans nouvel essai ; reprise manuelle seulement (décision 28) |
| La session Google expire | Reconnue (`login_required`) : tout s'arrête et l'écran le dit (L10c) ; reconnexion en cinq minutes par tunnel SSH, sans port ouvert |
| Google change l'écran de Search Console | Une page sans bouton reconnu passe en `not_offered` et attend 14 jours ; le reste du moteur n'en dépend pas ; libellés reconnus en français et en anglais |
| La session Google (profil Chrome) fuit | Sur le VPS seulement, dossier 700 ; jamais dans le dépôt, l'image ou GitHub ; le conteneur n'expose ni port publié ni le pilotage de Chrome, une seule action derrière un jeton |
| La lecture de Google et Bing allonge la rédaction d'une page | Deux recherches, espacées par la file de `lib/serp/fetch.ts`, et 5 explorations par trois : quelques dizaines de secondes, dans une tâche de fond ; cache de 7 jours |
| Quota SerpApi épuisé en cours de cycle | La page s'écrit sans fiche, jamais bloquée (§ 3.10) ; l'écran et le journal disent pourquoi ; « Vérifier » dans Paramètres donne le restant ; quota relevé avant le merge du L12a (§ 5) |
| Le rédacteur déclare couverte une question qu'il n'a pas traitée | Le contrôle vérifie le titre dans la page, un mot commun et une section non vide ; le cycle observé mesure l'écart avant que la règle fasse refuser |
| Les questions et le vocabulaire poussent au bourrage de mots-clés | Consigne d'emploi naturel, jamais de liste à recopier ; les contrôles de densité existants (`keywordDensityMax`) restent bloquants |
| La consigne grossit et coûte plus de jetons | Bloc plafonné (6 questions, 8 recherches associées, 15 termes, 8 suggestions) : quelques centaines de jetons par page |
| La révision ciblée casse la structure de la page (titre en double, hiérarchie sautée) | La page révisée repasse tout le contrôle ; réponse inexploitable → réécriture complète à la tentative suivante (§ 3.12) |
| Le plancher à 70 % laisse passer des pages trop courtes | La cible vient de concurrents réels, dans des bornes par type ; la couverture des questions mesure le fond ; Google ne fixe aucune longueur |
| Un contrôle qui plante à chaque passage garde une page indéfiniment | Le contrôle ne coûte aucun appel de modèle ; chaque plantage est journalisé avec sa cause et visible à l'écran de la page ; c'est un bug à corriger, jamais une raison de publier sans contrôle |
| Retirer l'API Google Indexing ralentit l'indexation | Elle n'était pas autorisée pour ces pages ; IndexNow, le plan du site et « Demander l'indexation » (L10) restent |
| Migration `030` : entre son application et le déploiement, l'ancien code n'écrit plus dans le cache SERP | Quelques minutes : l'écriture du cache échoue sans bruit (`writeCache`) et la lecture n'en dépend pas ; appliquée juste avant le merge |
| SerpApi change la forme de sa réponse Bing | Lecture défensive comme pour Google (champs absents → listes vides) ; réponses enregistrées dans les tests ; Bing absent → fiche Google seule |
