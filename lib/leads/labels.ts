// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the operator's words, in one place (docs/cadrage-leads.md)
// ─────────────────────────────────────────────────────────────────────────────
//
// docs/design.md § 9.7: never « lead », « token » or « SIREN » on screen.

import type { MatchLevel } from '@/src/core/domain/leads/qualification'
import type { PauseReason } from '@/src/core/domain/leads/sending'
import type { SiteClass } from '@/src/core/domain/leads/site'
import type { CollectionExclusion, CollectionSource, CollectionStatus } from './collections'
import type { MessageOutcome, MessageStatus, QueueView } from './messages'
import type { SendOff } from './send'

export const LEADS_TEXT = {
  navLabel: 'Prospection',
  eyebrow: 'Prospection',
  title: 'Prospection',
  subtitle: 'Les entreprises qui viennent de se créer, ce que vaut leur site, et l’e-mail qu’on leur prépare.',
  emptyTitle: 'Aucune collecte pour l’instant',
  emptyBody:
    'Chaque jour à 11 h, la collecte lit les entreprises que l’Insee a enregistrées la veille, puis cherche leurs noms de domaine. Aucun e-mail ne part sans votre validation.',
  offTitle: 'La collecte est coupée',
  offBody: 'Cochez « Collecte en service » dans Paramètres, groupe Prospection. Rien n’est envoyé aux entreprises collectées.',
  noKeyTitle: 'Clé de l’API Sirene absente',
  noKeyBody: 'Saisissez-la dans Paramètres, groupe Prospection : sans elle, la collecte ne lit rien.',
  onTitle: 'La collecte tourne chaque jour à 11 h',
  onBody:
    'Elle lit les entreprises enregistrées la veille par l’Insee, garde celles qui ont l’usage d’un site, puis cherche leurs noms de domaine. La nuit suivante, leurs sites sont lus, chaque entreprise devient un prospect, et l’e-mail des prospects joignables attend votre validation.',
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

/** Where a day was read. AFNIC asks that its data be named as such wherever it is reused. */
export const COLLECTION_SOURCE_LABELS: Readonly<Record<CollectionSource, string>> = {
  sirene: 'Entreprises (Insee)',
  afnic: 'Domaines .fr (AFNIC)',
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
    'Rien ne part sans votre validation. Chaque nuit prépare l’e-mail des prospects joignables ; une fois validé, il part en semaine entre 9 h et 18 h, quelques-uns à la fois, sous le plafond du jour.',
  queueSummary: ({ ready, validated, sent }: { ready: number; validated: number; sent: number }) =>
    `${ready.toLocaleString('fr-FR')} à valider, ${validated.toLocaleString('fr-FR')} en attente d’envoi, ${sent.toLocaleString('fr-FR')} envoyés. Rien ne part sans votre validation.`,
  openQueue: (ready: number) => (ready > 0 ? `Valider les e-mails (${ready.toLocaleString('fr-FR')})` : 'Ouvrir la file des e-mails'),
  backToLeads: 'Retour à la prospection',
  views: { ready: 'À valider', validated: 'Validés', sent: 'Envoyés' } satisfies Record<QueueView, string>,
  viewsLabel: 'Filtrer les e-mails',
  empty: {
    ready: 'Aucun e-mail à valider. La nuit en prépare pour chaque prospect joignable : une adresse publiée sur son site, et sa fenêtre de contact ouverte.',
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
  auditTitle: 'Ce que l’audit a relevé',
  auditMissing: 'L’audit de ce site manque : l’e-mail ne peut pas partir.',
  previewTitle: 'L’e-mail tel qu’il partira',
  subjectLabel: 'Objet',
  cannotPreview: (reason: string) => `Impossible de préparer cet e-mail : ${reason}.`,
  actions: {
    validate: 'Valider',
    correct: 'Corriger',
    discard: 'Écarter…',
    replied: 'A répondu',
  },
  actionHints: {
    validate: 'L’e-mail partira tel quel, dans la limite du plafond du jour',
    correct: 'Changer le nom de l’entreprise ou l’objet avant de valider',
    discard: 'Cet e-mail ne partira jamais',
    replied: 'La réponse arrive dans la boîte contact@ : la relance ne partira pas',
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
  validatedOn: (moment: string) => `Validé le ${moment}`,
  sentOn: (moment: string) => `Envoyé le ${moment}`,
  outcomeOn: (moment: string) => `le ${moment}`,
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
  onBody: 'En semaine de 9 h à 18 h, quelques e-mails validés à la fois, sous le plafond du jour.',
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
}

export const SITE_CLASS_LABELS: Readonly<Record<SiteClass, string>> = {
  aucun: 'Aucun site',
  parking: 'Domaine en attente',
  construction: 'Site en construction',
  faible: 'Site faible',
  correct: 'Site correct',
}
