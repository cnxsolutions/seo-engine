// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the operator's words, in one place (docs/cadrage-leads.md)
// ─────────────────────────────────────────────────────────────────────────────
//
// docs/design.md § 9.7: never « lead », « token » or « SIREN » on screen.

import type { MatchLevel } from '@/src/core/domain/leads/qualification'
import type { PauseReason } from '@/src/core/domain/leads/sending'
import type { HolderKind } from '@/src/core/domain/leads/shop'
import type { SiteClass } from '@/src/core/domain/leads/site'
import type { CollectionExclusion, CollectionSource, CollectionStatus } from './collections'
import type { ActivityGroup, Dimension, ProspectStatus, Region, SegmentTrouble, Source, TrackingPeriod } from '@/src/core/domain/leads/tracking'
import type { AuditState, AuditView } from './audit-list'
import type { MessageOutcome, MessageStatus, QueueView } from './messages'
import type { SendOff } from './send'

export const LEADS_TEXT = {
  navLabel: 'Prospection',
  eyebrow: 'Prospection',
  title: 'Prospection',
  subtitle: 'Les entreprises qui viennent de se créer et les cabinets comptables, ce que vaut leur site, et l’e-mail qu’on leur prépare.',
  emptyTitle: 'Aucune collecte pour l’instant',
  emptyBody:
    'Chaque jour à 11 h, la collecte lit les entreprises que l’Insee a enregistrées la veille, puis cherche leurs noms de domaine. Aucun e-mail ne part sans votre validation.',
  offTitle: 'La collecte est coupée',
  offBody: 'Cochez « Collecte en service » dans Paramètres, groupe Prospection. Rien n’est envoyé aux entreprises collectées.',
  noKeyTitle: 'Clé de l’API Sirene absente',
  noKeyBody: 'Saisissez-la dans Paramètres, groupe Prospection : sans elle, la collecte ne lit rien.',
  scheduleTitle: 'Ce qui tourne, et quand',
  scheduleSubtitle: 'Une entreprise passe par ces étapes dans l’ordre, de la première lecture à l’envoi. Les heures sont celles de Paris.',
  allSchedules: 'Tous les horaires de l’outil',
  settingsAction: 'Ouvrir les Paramètres',
  unreadableTitle: 'Prospection illisible',
  unreadableBody: 'Les collectes n’ont pas pu être lues. Rechargez la page, puis consultez les journaux si cela persiste.',
  keptTotal: 'Entreprises gardées',
  keptTotalHint: 'Depuis la première collecte',
  lastDay: 'Dernière journée lue',
  domainsFound: 'Domaines trouvés',
  domainsFoundHint: (checked: number) => `Pour ${checked.toLocaleString('fr-FR')} entreprises vérifiées`,
  domainsWithSite: 'Dont avec un site',
  domainsWithSiteHint: 'Une adresse web répond : site, page d’attente ou parking',
  sitesRead: 'Sites lus',
  sitesReadHint: 'Chaque nuit, consignes des sites respectées',
  prospects: 'Prospects',
  prospectsHint: 'Entreprises qualifiées, hors clients',
  prospectsProven: 'Site confirmé',
  prospectsProvenHint: 'Il affiche leur numéro d’entreprise',
  prospectsWithEmail: 'Adresses trouvées',
  prospectsWithEmailHint: (withEmail: number, prospects: number) =>
    prospects === 0 ? 'Publiées sur leur propre site' : `${Math.round((100 * withEmail) / prospects)} % des prospects`,
  audits: 'Audits prêts',
  auditsHint: 'Le site de chaque prospect joignable, lu la nuit',
  opposed: 'Désinscriptions',
  opposedHint: 'Définitives : plus aucun message',
  collectionsTitle: 'Dernières collectes',
  collectionsSubtitle:
    'Une ligne par journée et par source : les entreprises enregistrées par l’Insee, et les .fr enregistrés chez l’AFNIC. Combien lus, combien gardés, et pourquoi les autres ne le sont pas.',
  columns: { day: 'Journée', source: 'Source', read: 'Lues', kept: 'Gardées', excluded: 'Écartées', status: 'État' },
  noneExcluded: 'Aucune',
} as const

// ─── The audits (P9h) ────────────────────────────────────────────────────────

export const AUDITS_TEXT = {
  title: 'Audits des prospects',
  subtitle:
    'Un audit par prospect joignable : son site, le test de vitesse de Google, sa place sur Google Maps (sur Google pour une boutique en ligne) et le concurrent qui passe devant. Un e-mail n’en sort que si le concurrent a vraiment plus, si Google ne montre pas la boutique, ou si le site est en préparation.',
  viewsLabel: 'Filtrer les audits',
  views: { new: 'Nouveau modèle', behind: 'Un concurrent devant', shops: 'Boutiques en ligne', launch: 'Sites en préparation', old: 'Ancien modèle' } satisfies Record<AuditView, string>,
  empty: {
    new: 'Aucun audit du nouveau modèle pour l’instant. Ils se font chaque nuit à 1 h 30.',
    behind: 'Aucun concurrent prouvé devant un prospect pour l’instant. La nuit compare les prospects dont la place sur Google Maps a été lue dans la journée.',
    shops: 'Aucune boutique en ligne parmi les prospects audités. Le tri se fait chaque matin.',
    launch: 'Aucun site en préparation parmi les prospects audités.',
    old: 'Aucun audit de l’ancien modèle.',
  } satisfies Record<AuditView, string>,
  states: {
    behind: { label: 'Un concurrent devant', cls: 'badge badge-warning' },
    launch: { label: 'Site en préparation', cls: 'badge badge-info' },
    even: { label: 'Aucun écart net', cls: 'badge badge-muted' },
    tonight: { label: 'Audit incomplet : comparaison cette nuit', cls: 'badge badge-info' },
    awaiting: { label: 'Audit incomplet : comparaison à venir', cls: 'badge badge-info' },
    shop_listed: { label: 'Sur la première page de Google', cls: 'badge badge-success' },
    shop_unlisted: { label: 'Pas sur la première page de Google', cls: 'badge badge-warning' },
    shop_waiting: { label: 'Boutique : recherche à venir', cls: 'badge badge-info' },
    shop_off: { label: 'Boutique non comparée', cls: 'badge badge-muted' },
    no_search: { label: 'Pas de recherche locale', cls: 'badge badge-muted' },
    closed: { label: 'Fenêtre passée', cls: 'badge badge-muted' },
    old: { label: 'Ancien modèle', cls: 'badge badge-muted' },
  } satisfies Record<AuditState, { label: string; cls: string }>,
  notes: {
    even: 'Comparé à son premier concurrent : rien d’assez net pour lui écrire.',
    shop_even: 'Comparée à la première boutique comparable : rien d’assez net pour lui écrire.',
    shop_off: 'Aucune recherche à faire sur Google : pas de concurrent à montrer, donc pas d’e-mail.',
    no_search: 'Ses clients ne le cherchent pas par ville sur Google Maps : pas de concurrent à montrer, donc pas d’e-mail.',
    closed: 'Sa fenêtre de contact est passée avant la comparaison : aucun e-mail ne partira.',
    old: 'Fait avant la comparaison avec un concurrent. Il ne sert plus à écrire.',
  },
  tonight: (when: string) => `Sa place sur Google Maps est lue. L’audit se refait avec son concurrent ${when}, puis l’e-mail se prépare.`,
  shopTonight: (when: string) => `Sa place sur Google est lue. L’audit se refait avec la boutique qui passe devant ${when}, puis l’e-mail se prépare.`,
  reasonsTitle: (reasons: number) => `Ce que l’e-mail peut dire (${reasons})`,
  gapsTitle: (gaps: number) => `Ce que son concurrent a de plus (${gaps})`,
  offersTitle: 'Ce que l’e-mail lui propose',
  launch: (announced: string | null) =>
    announced ? `Son site annonce «\u00a0${announced}\u00a0». L’e-mail lui propose d’être trouvé dès l’ouverture.` : 'Son site demande encore à Google de ne pas l’afficher. L’e-mail lui propose d’être trouvé dès l’ouverture.',
  madeOn: (day: string) => `Fait le ${day}`,
  speed: (score: number) => `Vitesse sur téléphone : ${score} sur 100`,
  noSpeed: 'Vitesse pas encore testée',
  viewed: (moment: string) => `Ouvert par le prospect le ${moment}`,
  open: 'Voir l’audit',
  openFor: (company: string) => ` de ${company}, dans un nouvel onglet`,
  message: 'E-mail',
  noMessage: 'Aucun e-mail',
  openQueue: 'Ouvrir la file des e-mails',
  pager: 'Pages des audits',
  previous: 'Précédente',
  next: 'Suivante',
} as const

/** Where a day was read. AFNIC asks that its data be named as such wherever it is reused. */
export const COLLECTION_SOURCE_LABELS: Readonly<Record<CollectionSource, string>> = {
  sirene: 'Entreprises (Insee)',
  afnic: 'Domaines .fr (AFNIC)',
  sirene_stock: 'Cabinets comptables installés',
}

/** Why a company or a name was not kept, in the order of the rules (R1 to R3), then the AFNIC list's. */
export const EXCLUSION_LABELS: Readonly<Record<CollectionExclusion, string>> = {
  diffusion_partielle: 'refusent la prospection',
  opposition: 'opposées à tout contact',
  personne_physique: 'entrepreneurs individuels',
  societe_civile: 'SCI et sociétés civiles',
  patrimoine: 'location immobilière et indivisions',
  holding: 'holdings et sièges sociaux',
  association: 'associations',
  societe_etrangere: 'sociétés étrangères sans immatriculation en France',
  secteur_public: 'secteur public',
  cessee: 'déjà fermées',
  incomplete: 'fiches incomplètes',
  nom_illisible: 'noms illisibles',
}

export const COLLECTION_STATUS_LABELS: Readonly<Record<CollectionStatus, { label: string; cls: string }>> = {
  running: { label: 'En cours', cls: 'badge badge-info' },
  done: { label: 'Lue', cls: 'badge badge-success' },
  failed: { label: 'Échec', cls: 'badge badge-danger' },
}

// ─── The e-mails (P5) ────────────────────────────────────────────────────────

export const SENDING_TEXT = {
  navLabel: 'E-mails aux prospects',
  eyebrow: 'Prospection',
  title: 'E-mails aux prospects',
  subtitle:
    'Rien ne part sans votre validation. Chaque nuit prépare l’e-mail des prospects joignables qu’un concurrent dépasse sur Google, que Google ne montre pas, ou dont le site est en préparation ; une fois validé, il part en semaine, hors jours fériés, entre 9 h et 18 h, quelques-uns à la fois, sous le plafond du jour.',
  queueSummary: ({ ready, blocked, validated, sent }: { ready: number; blocked: number; validated: number; sent: number }) =>
    `${ready.toLocaleString('fr-FR')} à valider, ${blocked > 0 ? `${blocked.toLocaleString('fr-FR')} en attente d’un nouvel audit, ` : ''}${validated.toLocaleString('fr-FR')} en attente d’envoi, ${sent.toLocaleString('fr-FR')} envoyés. Rien ne part sans votre validation.`,
  openQueue: (ready: number) => (ready > 0 ? `Valider les e-mails (${ready.toLocaleString('fr-FR')})` : 'Ouvrir la file des e-mails'),
  views: { ready: 'À valider', validated: 'Validés', sent: 'Envoyés' } satisfies Record<QueueView, string>,
  viewsLabel: 'Filtrer les e-mails',
  empty: {
    ready: 'Aucun e-mail à valider. La nuit en prépare un quand trois choses sont réunies : une adresse publiée sur le site du prospect, sa fenêtre de contact ouverte, et un concurrent qui a plus que lui sur Google, ou un site encore en préparation.',
    validated: 'Aucun e-mail en attente d’envoi.',
    sent: 'Aucun e-mail envoyé pour l’instant.',
  } satisfies Record<QueueView, string>,
  step: { 1: 'Premier e-mail', 2: 'Relance' } as Readonly<Record<1 | 2, string>>,
  match: {
    siren: 'Site confirmé : il affiche le numéro de l’entreprise',
    indice: 'Site probable : vérifiez qu’il est bien celui de cette entreprise',
  } satisfies Record<MatchLevel, string>,
  score: (score: number) => `Score ${score}`,
  contactUntil: (day: string) => `à écrire avant le ${day}`,
  addressFoundOn: 'Adresse trouvée sur',
  site: 'Site',
  gapsTitle: 'Pourquoi lui écrire, dans les mots de l’audit',
  offersTitle: 'Son site est en préparation : ce que l’e-mail lui propose',
  auditOpen: 'Voir l’audit, comme le prospect le verra',
  noGap: 'Aucun écart prouvé : sans lui, aucun e-mail ne part.',
  auditMissing: 'L’audit de ce site manque : l’e-mail ne peut pas partir.',
  previewTitle: 'L’e-mail tel que le prospect le verra',
  previewLabel: (company: string) => `L’e-mail pour ${company}`,
  subjectLabel: 'Objet',
  cannotPreview: (reason: string) => `Impossible de préparer cet e-mail : ${reason}.`,
  actions: {
    validate: 'Valider',
    correct: 'Corriger',
    discard: 'Écarter…',
    replied: 'A répondu',
    client: 'Devenu client',
    declined: 'A refusé',
  },
  actionHints: {
    validate: 'L’e-mail partira tel quel, dans la limite du plafond du jour',
    correct: 'Changer le nom de l’entreprise ou l’objet avant de valider',
    discard: 'Cet e-mail ne partira jamais',
    replied: 'La réponse arrive dans la boîte contact@ : la relance ne partira pas',
    client: 'Puis créer son site dans le moteur, son nom et son adresse déjà remplis',
    declined: 'Il ne veut pas donner suite : la relance ne partira pas',
  },
  actionsLabel: (company: string) => `Actions pour ${company}`,
  correctTitle: 'Corriger avant de valider',
  correctCompany: 'Nom de l’entreprise, tel qu’on l’écrit',
  correctCompanyHint: (name: string) => `Vide : « ${name} », tel que l’Insee l’enregistre`,
  correctSubject: 'Objet de l’e-mail',
  correctSubjectHint: 'Vide : celui du gabarit',
  correctConfirm: 'Valider avec ces corrections',
  discardTitle: 'Écarter cet e-mail ?',
  discardBody: 'Il ne partira pas, et la nuit n’en préparera pas d’autre pour cette étape. Le prospect reste dans la liste.',
  discardConfirm: 'Écarter',
  done: {
    validate: 'Validé : il partira dans la journée ouvrée.',
    discard: 'Écarté.',
    replied: 'Noté : la séquence s’arrête.',
  },
  // When the next ones come, and why one waits
  nextTitle: (when: string) => `Prochaine préparation d’e-mails : ${when}`,
  nextStopped: 'Aucun e-mail ne se prépare en ce moment',
  nextBody: (maps: string, shops: string) =>
    `Un e-mail se prépare quand l’audit montre un concurrent devant le prospect, une boutique que Google ne montre pas, ou un site en préparation. Trois étapes, dans l’ordre : sa place sur Google Maps (${maps}) ou, pour une boutique en ligne, sur Google (${shops}) ; son audit la nuit qui suit ; puis l’e-mail, prêt vers 2 h.`,
  nextPlace: (when: string) => `prochaine lecture ${when}`,
  nextPlaceStopped: (reason: string) => `à l’arrêt : ${reason}`,
  blockedTitle: (count: number) => (count > 1 ? `${count} e-mails attendent un nouvel audit` : 'Un e-mail attend un nouvel audit'),
  blockedBody: 'Leur audit est à refaire avant d’écrire : la nuit s’en charge. Il n’y a rien à valider d’ici là.',
  blockedStatus: 'Audit à refaire',
  blockedWaitingPage: 'Son site est en préparation. Une fois l’audit refait, l’e-mail lui proposera d’être trouvé dès l’ouverture.',
  blockedOther: 'Son audit a été fait avant la comparaison avec un concurrent. S’il n’a pas pu être refait la nuit dernière, sa page est réservée ou vide, ou n’a pas répondu à l’outil.',
  blockedRetry: (next: string, until: string) =>
    `L’outil le refait ${next}, puis réessaie chaque nuit jusqu’au ${until}. Sans audit d’ici là, cet e-mail s’efface seul.`,
  blockedLast: 'Son audit n’a pas pu être refait à temps et sa fenêtre de contact se ferme : cet e-mail s’efface cette nuit.',
  nextSending: (when: string) => `Prochain passage ${when}.`,
  validatedOn: (moment: string) => `Validé le ${moment}`,
  validatedBySegment: 'validé par son segment automatique',
  auditViewedOn: (moment: string) => `Audit consulté le ${moment}`,
  sentOn: (moment: string) => `Envoyé le ${moment}`,
  outcomeOn: (outcome: string, moment: string) => `${outcome} le ${moment}`,
  changed: 'Cet e-mail a changé entre-temps : la page se recharge.',
  failed: 'L’action n’a pas abouti. Réessayez, puis consultez les journaux si cela persiste.',
  cannotRender: (reason: string) => `Cet e-mail ne peut pas partir : ${reason}.`,
  pager: 'Pages de la file',
  previous: 'Précédente',
  next: 'Suivante',
  // The state of the sending (MAIL-5, MAIL-6, R10)
  todayLabel: 'Envoyés aujourd’hui',
  todayHint: (cap: number) => `Plafond du jour : ${cap}`,
  windowSent: 'Envoyés sur 30 jours',
  windowSentHint: (replied: number) => (replied === 0 ? 'Aucune réponse' : `${replied} réponse${replied > 1 ? 's' : ''}`),
  windowBounced: 'Rebonds',
  windowBouncedHint: 'Pause au-delà de 3 % des envois',
  windowComplained: 'Plaintes',
  windowComplainedHint: 'Pause au-delà de 0,1 %, soit dès la première',
  pause: 'Mettre l’envoi en pause',
  resume: 'Reprendre l’envoi',
  resumeTitle: 'Reprendre l’envoi ?',
  resumeBody:
    'Les e-mails validés repartiront dès la prochaine passe. Si la pause vient des rebonds ou des plaintes, vérifiez d’abord dans Brevo ce qui s’est passé : une nouvelle plainte la rouvrira.',
  switchFailed: 'L’interrupteur n’a pas répondu. Réessayez.',
  onTitle: 'L’envoi tourne',
  onBody: 'En semaine, hors jours fériés, de 9 h à 18 h : quelques e-mails validés à la fois, sous le plafond du jour.',
} as const

/** Why nothing leaves, and what to do about it. */
export const SENDING_OFF_TEXT: Readonly<Record<SendOff, { title: string; body: string; settings: boolean }>> = {
  disabled: {
    title: 'La prospection est coupée',
    body: 'Rien ne part tant que « Collecte en service » n’est pas cochée dans Paramètres, groupe Prospection.',
    settings: true,
  },
  no_smtp: {
    title: 'Aucun serveur d’envoi pour la prospection',
    body: 'Saisissez le serveur Brevo et sa clé SMTP réservée au démarchage dans Paramètres, groupe Envoi de la prospection. Celui des e-mails aux clients ne sert jamais ici.',
    settings: true,
  },
  no_webhook: {
    title: 'Le webhook de Brevo n’est pas configuré',
    body: 'Sans lui, aucun rebond ni aucune plainte ne pourrait mettre l’envoi en pause : rien ne part. Saisissez son secret dans Paramètres, groupe Envoi de la prospection, puis déclarez le webhook dans Brevo.',
    settings: true,
  },
  paused: {
    title: 'L’envoi est en pause',
    body: 'Les e-mails validés attendent la reprise.',
    settings: false,
  },
}

/** Where a prospect stands on Google Maps, and who is first (P9a): for the operator only, no prospect reads it. */
export const STANDING_TEXT = {
  title: 'Sur Google Maps',
  toRead: (when: string) => `L’outil lira ce qu’il vend ${when}, puis cherchera sa place.`,
  shopDue: (when: string) => `Sa place sur Google sera cherchée ${when} au plus tôt : dix boutiques par jour, celles dont la fenêtre de contact se ferme d’abord.`,
  due: (when: string, rank: number) => `Sa place sur Google Maps sera lue ${when} : ${ordinal(rank)} dans la file, cinq prospects par passage, les comptables d’abord.`,
  farOff: (when: string) => `Sa place sur Google Maps ne sera pas lue avant ${when} : plus de cent prospects passent devant lui.`,
  notDue: (rhythm: string) => `Sa place sur Google Maps n’est pas encore lue. Les passages ont lieu ${rhythm}.`,
  place: (rank: number, read: number) => `${ordinal(rank)} sur ${read} résultats lus`,
  outcome: {
    unranked: (read: number) => `Sa fiche existe, mais pas dans les ${read} résultats lus`,
    absent: (read: number) => `Absent des ${read} résultats lus, et aucune fiche à son nom`,
    unsure: (read: number) => `Pas vu parmi ${read} résultat${read > 1 ? 's' : ''}, sans pouvoir le dire absent : liste trop courte, ou une fiche porte le même nom`,
    online: 'Pas de clientèle locale (logiciel, vente en ligne, conseil à distance) : aucune recherche faite',
    agency: 'Vend des sites, du référencement ou du marketing, comme CNX : à écarter',
    no_trade: 'Son site ne dit pas clairement son métier : aucune recherche faite',
    no_town: 'Son site ne nomme aucune ville : aucune recherche faite',
    unreadable: 'Lecture impossible cette fois (son site ou Google Maps)',
    challenge: 'Google a demandé une vérification : aucune recherche pendant sept jours',
  },
  own: 'Sa fiche',
  competitor: (rank: number) => `Premier concurrent (${ordinal(rank)})`,
  noCompetitor: 'Aucun concurrent avec un site à lui parmi les premiers résultats',
  rating: (rating: number) => `${rating.toFixed(1).replace('.', ',')} sur 5`,
  reviews: (count: number) => (count === 0 ? 'aucun avis' : `${count} avis`),
  reviewsUnknown: 'nombre d’avis non affiché par Google',
  site: 'son site',
  redo: 'Refaire la recherche',
  readOn: (day: string) => `Lu le ${day}`,
  newTab: ' (s’ouvre dans un nouvel onglet)',
} as const

/** Where an online shop stands on Google for what it sells, and who holds the page (P9f): for the operator only. */
export const SHOP_TEXT = {
  title: 'Sur Google',
  listed: (rank: number) => `${ordinal(rank)} sur la première page de Google`,
  outcome: {
    unlisted: 'Pas sur la première page de Google',
    preorder: 'Rien ne s’achète encore sur son site (précommande) : aucune recherche faite',
    foreign: 'Son site n’est pas en français : aucune recherche faite',
    wholesale: 'Vend à des magasins ou à des professionnels, pas à des particuliers : aucune recherche faite',
    no_product: 'Son site ne dit pas clairement ce qu’il vend : aucune recherche faite',
    no_demand: 'Google ne propose aucune recherche sur ses produits : trop peu de gens les cherchent',
    unreadable: 'Recherche impossible cette fois : l’outil réessaie un autre jour, trois fois au plus',
  },
  products: 'Ce qu’elle vend',
  unknown: 'Google ne montre aucune page de son site',
  holders: (count: number) => `Qui tient la première page (${count})`,
  holder: (rank: number) => `${ordinal(rank)} :`,
  rival: (rank: number) => `Concurrent comparable (${ordinal(rank)})`,
  noRival: 'Aucune boutique spécialisée comparable sur cette page',
  ai: {
    cites: 'La réponse de l’IA de Google renvoie vers ce concurrent',
    unread: 'L’IA de Google répond aussi à cette recherche ; sa réponse n’a pas été lue',
  },
  kinds: {
    specialist: 'boutique spécialisée',
    generalist: 'boutique généraliste',
    big: 'grande enseigne ou place de marché',
    maker: 'marque',
    media: 'guide, vidéo ou réseau social',
    other: 'autre site',
  } satisfies Record<HolderKind, string>,
  unreadKind: 'site illisible',
} as const

function ordinal(rank: number): string {
  return rank === 1 ? '1er' : `${rank}e`
}

export const PAUSE_REASON_TEXT: Readonly<Record<PauseReason, string>> = {
  manual: 'Mise en pause à la main',
  bounces: 'Pause automatique : les rebonds ont dépassé 3 % des envois des 30 derniers jours',
  complaints: 'Pause automatique : un destinataire a signalé un e-mail comme indésirable',
}

export const MESSAGE_STATUS_LABELS: Readonly<Record<MessageStatus, { label: string; cls: string }>> = {
  ready: { label: 'À valider', cls: 'badge badge-info' },
  validated: { label: 'Validé', cls: 'badge badge-info' },
  sending: { label: 'En cours d’envoi', cls: 'badge badge-info' },
  sent: { label: 'Envoyé', cls: 'badge badge-success' },
  discarded: { label: 'Écarté', cls: 'badge badge-muted' },
  expired: { label: 'Expiré', cls: 'badge badge-muted' },
  failed: { label: 'Non parti', cls: 'badge badge-danger' },
}

export const OUTCOME_LABELS: Readonly<Record<MessageOutcome, { label: string; cls: string }>> = {
  replied: { label: 'A répondu', cls: 'badge badge-success' },
  bounced: { label: 'Rebond', cls: 'badge badge-warning' },
  complained: { label: 'Plainte', cls: 'badge badge-danger' },
  client: { label: 'Devenu client', cls: 'badge badge-success' },
  declined: { label: 'A refusé', cls: 'badge badge-muted' },
}

export const SITE_CLASS_LABELS: Readonly<Record<SiteClass, string>> = {
  aucun: 'Aucun site',
  parking: 'Domaine en attente',
  construction: 'Site en construction',
  faible: 'Site faible',
  correct: 'Site correct',
}

// ─── The tracking (P6: SUIV-1 to SUIV-4) ─────────────────────────────────────

export const TRACKING_TEXT = {
  eyebrow: 'Prospection',
  title: 'Suivi de la prospection',
  subtitle:
    'Ce que deviennent les entreprises collectées : combien ont une adresse, combien ont reçu un e-mail, lu leur audit, répondu, signé. Et les segments assez sûrs pour partir sans votre validation.',
  periodsLabel: 'Période',
  period: (days: TrackingPeriod) => `${days} jours`,
  periodHint: (days: TrackingPeriod) => `Entreprises collectées ces ${days} derniers jours`,
  statusTitle: 'Où en sont les entreprises',
  statusEmpty: 'Aucune entreprise collectée sur cette période.',
  ratesTitle: 'Taux',
  dimensionsLabel: 'Regrouper par',
  dimensions: { activity: 'Activité', region: 'Région', source: 'Source du site' } satisfies Record<Dimension, string>,
  columns: {
    segment: 'Segment',
    companies: 'Entreprises',
    withEmail: 'Adresse trouvée',
    sent: 'E-mail envoyé',
    viewed: 'Audit consulté',
    replied: 'Réponse',
    clients: 'Clients',
    complaints: 'Plaintes',
    bounced: 'Rebonds',
    state: 'Envoi',
  },
  ratesNote:
    'Adresse trouvée : sur les entreprises. Audit consulté, réponse, clients, plaintes, rebonds : sur les entreprises qui ont reçu un e-mail.',
  segmentsTitle: 'Envoi automatique par segment',
  segmentsBody:
    'Un segment (une activité dans une région) peut valider ses e-mails sans vous, s’il a reçu au moins 20 e-mails ces 90 derniers jours, sans aucune plainte, avec moins de 3 % de rebonds. Seuls les prospects dont le site affiche le numéro de l’entreprise partent ainsi ; les autres attendent toujours votre validation. Plafonds, pause et interrupteur restent ceux de l’envoi. Une plainte, ou des rebonds au-delà de 3 %, le repassent aussitôt en validation manuelle.',
  segmentsEmpty: 'Aucun e-mail envoyé ces 90 derniers jours : aucun segment à juger.',
  segmentLabel: (activity: string, region: string) => `${activity} · ${region}`,
  manual: 'Validation manuelle',
  automaticSince: (moment: string) => `Automatique depuis le ${moment}`,
  notYet: (missing: number) => `Encore ${missing} e-mail${missing > 1 ? 's' : ''} avant de pouvoir juger`,
  troubled: {
    complaints: 'Une plainte : reste en validation manuelle',
    bounces: 'Trop de rebonds : reste en validation manuelle',
  } satisfies Record<SegmentTrouble, string>,
  turnOn: 'Passer en automatique',
  turnOff: 'Repasser en manuel',
  turnOnTitle: 'Passer ce segment en automatique ?',
  turnOnBody:
    'Ses e-mails prêts seront validés à chaque passe d’envoi, sans vous, s’ils visent une entreprise dont le site affiche le numéro. Ils partent sous le plafond du jour, comme les autres. Vous pourrez le repasser en manuel à tout moment.',
  turnOnConfirm: 'Passer en automatique',
  notEligible: 'Les chiffres de ce segment ne le permettent pas (ou plus) : la page se recharge.',
  failed: 'L’action n’a pas abouti. Réessayez, puis consultez les journaux si cela persiste.',
  actionsLabel: (segment: string) => `Envoi du segment ${segment}`,
  pager: 'Pages des segments',
  previous: 'Précédente',
  next: 'Suivante',
} as const

/** SUIV-1: a company is counted once, at its furthest status. */
export const PROSPECT_STATUS_LABELS: Readonly<Record<ProspectStatus, { label: string; hint: string }>> = {
  spotted: { label: 'Repérées', hint: 'Collectées, sans site lu pour l’instant ou sans site' },
  qualified: { label: 'Qualifiées', hint: 'Site lu, aucun e-mail préparé' },
  ready: { label: 'E-mail prêt', hint: 'À valider ou en attente d’envoi' },
  sent: { label: 'E-mail envoyé', hint: 'Sans suite pour l’instant' },
  viewed: { label: 'Audit consulté', hint: 'Ont ouvert la page de leur audit' },
  replied: { label: 'Ont répondu', hint: 'Marquées « A répondu »' },
  client: { label: 'Clients', hint: 'Marquées « Devenu client »' },
  declined: { label: 'Ont refusé', hint: 'Marquées « A refusé »' },
  opposed: { label: 'Opposées', hint: 'Désinscrites, ou ont signalé l’e-mail comme indésirable' },
}

/** The groups of `lead_activity_group` (migration 039), by NAF division. */
export const ACTIVITY_GROUP_LABELS: Readonly<Record<ActivityGroup, string>> = {
  btp: 'BTP',
  commerce: 'Commerce',
  conseil: 'Conseil et services techniques',
  services_personne: 'Services à la personne',
  services_entreprises: 'Services aux entreprises',
  hotellerie: 'Hôtellerie, restauration',
  sante: 'Santé, action sociale',
  information: 'Information, communication',
  immobilier: 'Immobilier',
  transport: 'Transport, logistique',
  industrie: 'Industrie, énergie',
  loisirs: 'Arts, sports, loisirs',
  enseignement: 'Enseignement',
  finance: 'Finance, assurance',
  agriculture: 'Agriculture, pêche',
  autre: 'Autre activité',
}

/** The regions of `lead_region` (migration 039), by their Insee code. */
export const REGION_LABELS: Readonly<Record<Region, string>> = {
  '11': 'Île-de-France',
  '24': 'Centre-Val de Loire',
  '27': 'Bourgogne-Franche-Comté',
  '28': 'Normandie',
  '32': 'Hauts-de-France',
  '44': 'Grand Est',
  '52': 'Pays de la Loire',
  '53': 'Bretagne',
  '75': 'Nouvelle-Aquitaine',
  '76': 'Occitanie',
  '84': 'Auvergne-Rhône-Alpes',
  '93': 'Provence-Alpes-Côte d’Azur',
  '94': 'Corse',
  '01': 'Guadeloupe',
  '02': 'Martinique',
  '03': 'Guyane',
  '04': 'La Réunion',
  '06': 'Mayotte',
  autre: 'Autre territoire',
}

export const SOURCE_LABELS: Readonly<Record<Source, string>> = {
  afnic: 'Domaine du jour (AFNIC)',
  nom: 'Domaine tiré du nom',
  aucun: 'Aucun site trouvé',
}

/** The label of a key of `lead_rates`, whatever the dimension. */
export function dimensionLabel(dimension: Dimension, key: string): string {
  const labels: Readonly<Record<string, string>> =
    dimension === 'activity' ? ACTIVITY_GROUP_LABELS : dimension === 'region' ? REGION_LABELS : SOURCE_LABELS
  return labels[key] ?? key
}
