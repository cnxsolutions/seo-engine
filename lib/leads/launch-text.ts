// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the words for a site about to open: the e-mail and the page
// docs/cadrage-leads.md § P10, rules A5, A6, R8; docs/design.md § 9.7
// ─────────────────────────────────────────────────────────────────────────────
//
// Fixed texts (decision 11): no model writes to a prospect. What is said of the
// site is quoted from it, with the day it was read; what is said of Google comes
// from the search that was made, or from a published study, named. The rest is an
// offer, and reads as one.
//
// Of the AI, one thing is promised: it prepares, a person validates.

import type { LaunchStepId, AuditLaunch, ToolId } from '@/src/core/domain/leads/launch'
import type { AuditRival } from '@/src/core/domain/leads/audit'
import { count, decimal, ordinal } from './audit-rival-text'
import { frenchDate } from './audit-text'

export interface ToolText {
  /** What it is, after « un ». */
  title: string
  /** On one line, for the e-mail. */
  short: string
  items: readonly string[]
  /** What the AI prepares. */
  ai: string
}

export const TOOL_TEXT: Readonly<Record<ToolId, ToolText>> = {
  jobs: {
    title: 'Un logiciel pour vos devis et vos chantiers',
    short: 'devis depuis le téléphone, planning des chantiers, relances',
    items: ['Le devis fait sur place, depuis votre téléphone', 'Le planning des chantiers, partagé avec l’équipe', 'Les relances de devis et de factures, à la bonne date'],
    ai: 'L’IA rédige le devis à partir de vos notes.',
  },
  vehicles: {
    title: 'Un logiciel pour vos véhicules et vos clients',
    short: 'fiches des véhicules, demandes de rendez-vous, relances',
    items: ['Chaque véhicule avec ses photos, son prix et son historique', 'Les demandes d’essai et de rendez-vous au même endroit', 'Les relances et les rappels, à la bonne date'],
    ai: 'L’IA rédige l’annonce du véhicule et la réponse à chaque demande.',
  },
  shop: {
    title: 'Un logiciel pour votre stock et vos commandes',
    short: 'stock à jour, commandes au même endroit, fichier clients',
    items: ['Le stock à jour, en ligne comme en magasin', 'Toutes les commandes au même endroit', 'Un fichier clients, pour faire revenir ceux qui ont déjà acheté'],
    ai: 'L’IA repère ce qu’il faut recommander et rédige les fiches produit.',
  },
  orders: {
    title: 'Une application pour vos commandes et vos réservations',
    short: 'commande en ligne, réservations, clients fidèles',
    items: ['La commande et la réservation en ligne, sans appel', 'Le service du jour sur un seul écran', 'Un fichier clients, pour faire revenir les habitués'],
    ai: 'L’IA rédige la réponse à chaque avis et à chaque demande de groupe.',
  },
  transport: {
    title: 'Un logiciel pour vos demandes et vos trajets',
    short: 'demandes en ligne, planning, suivi envoyé au client',
    items: ['Les demandes prises en ligne, à toute heure', 'Le planning des trajets, visible sur téléphone', 'Le suivi envoyé au client, sans appel'],
    ai: 'L’IA range chaque demande et rédige le devis.',
  },
  training: {
    title: 'Un logiciel pour vos inscriptions et vos sessions',
    short: 'inscriptions en ligne, sessions, attestations',
    items: ['L’inscription en ligne, avec ses documents', 'Les sessions et les présences au même endroit', 'Les convocations et les attestations, sans ressaisie'],
    ai: 'L’IA rédige les convocations, les relances et les réponses.',
  },
  appointments: {
    title: 'Une application pour vos rendez-vous',
    short: 'rendez-vous en ligne, rappels, demandes au même endroit',
    items: ['La prise de rendez-vous en ligne, à toute heure', 'Un rappel envoyé avant chaque rendez-vous', 'Toutes les demandes au même endroit'],
    ai: 'L’IA rédige la réponse à chaque demande.',
  },
  crm: {
    title: 'Un CRM fait pour votre activité',
    short: 'contacts et dossiers au même endroit, devis, relances',
    items: ['Chaque contact et chaque dossier au même endroit', 'Les devis et les relances, à la bonne date', 'Vos chiffres de la semaine sur un écran'],
    ai: 'L’IA résume chaque échange et rédige la relance.',
  },
}

export const STEP_TEXT: Readonly<Record<LaunchStepId, { title: string; detail: string }>> = {
  profile: { title: 'Votre fiche Google.', detail: 'C’est elle qui vous met sur la carte. Elle est gratuite et peut s’ouvrir avant votre site.' },
  pages: { title: 'Une page par service.', detail: 'Chaque page est une recherche de plus où l’on peut vous trouver.' },
  reviews: { title: 'Vos premiers avis.', detail: 'Un lien à envoyer à vos premiers clients, prêt le jour de l’ouverture.' },
  noindex: { title: 'Laisser Google entrer.', detail: 'Votre site lui demande aujourd’hui de ne pas l’afficher. C’est normal avant l’ouverture, et à retirer le jour venu.' },
}

/**
 * Ahrefs, « How long does it take to rank in Google? » (2025): the first ten
 * results of 1.3 million searches in the United States, 72.9 % of the pages over
 * three years old. For whoever nobody looks for in a town: there is no local figure.
 */
export const STUDY = {
  figure: '73 %',
  sentence: 'des pages dans les dix premiers résultats de Google ont plus de 3 ans.',
  advice: 'Plus tôt vos pages existent, plus tôt elles peuvent y arriver.',
  source: 'Étude Ahrefs, 2025 : 1,3 million de recherches aux États-Unis.',
  link: 'Voir l’étude',
  url: 'https://ahrefs.com/blog/how-long-does-it-take-to-rank/',
} as const

/** What the site said the day it was read. */
export function launchSentence({ announced }: AuditLaunch, domain: string, readOn: string): string {
  const day = frenchDate(readOn)
  return announced ? `Le ${day}, ${domain} disait «\u00a0${announced}\u00a0».` : `Le ${day}, ${domain} demandait encore à Google de ne pas l’afficher.`
}

/** What the e-mail shows of the first competitor: his reviews, else his place. */
export function rivalFigure({ reviews, rank }: AuditRival): string {
  return reviews ? `${count(reviews)} avis` : ordinal(rank)
}

/** Whose figure that is, and what else was read of him. */
export function rivalSentence(sign: string, { rank, rating, pages }: AuditRival): string {
  const details = [
    `${ordinal(rank)} sur Google Maps`,
    ...(rating === null ? [] : [`noté ${decimal(rating)} sur 5`]),
    ...(pages === null ? [] : [`${count(pages)} ${pages > 1 ? 'pages' : 'page'} sur son site`]),
  ]
  return `${sign} : ${details.join(', ')}.`
}

export const LAUNCH_EMAIL_TEXT = {
  eyebrow: 'Avant votre ouverture',
  /** With a competitor to show: his figure. */
  rivalPhrase: ({ reviews, rank }: AuditRival) =>
    `préparez votre ouverture, un concurrent ${reviews ? `a déjà ${count(reviews)} avis` : `est déjà ${ordinal(rank)}`}`,
  announcedPhrase: 'soyez trouvé dès l’ouverture',
  hiddenPhrase: 'votre site est encore caché à Google',
  announcedMoment: 'C’est le bon moment pour préparer la suite.',
  hiddenMoment: 'C’est normal avant l’ouverture, et à retirer le jour venu.',
  rivalIntro: 'Vos futurs clients cherchent déjà. Voici un concurrent qu’ils trouvent :',
  offer: 'Ce que nous pouvons préparer avec vous :',
  found: { title: 'Être trouvé dès l’ouverture', detail: 'Votre fiche Google, une page par service, vos premiers avis.' },
  tool: ({ short, ai }: ToolText) => `${short.charAt(0).toUpperCase()}${short.slice(1)}. ${ai} Vous validez.`,
  action: 'Voir le détail',
  reply: 'Répondez avec votre date d’ouverture, je vous dis par quoi commencer.',
  reminderPhrase: 'préparez votre ouverture',
  reminderIntro: 'Nous vous avons écrit la semaine dernière. Voici l’essentiel, pour préparer votre ouverture.',
} as const

/** What CNX can prepare: to be found, always; the tool of the trade, unless they write software themselves. */
export function launchOffers({ tool }: AuditLaunch): { title: string; detail: string }[] {
  const text = tool && TOOL_TEXT[tool]
  return [LAUNCH_EMAIL_TEXT.found, ...(text ? [{ title: text.title, detail: LAUNCH_EMAIL_TEXT.tool(text) }] : [])]
}

export const LAUNCH_PAGE_TEXT = {
  eyebrow: 'Avant votre ouverture',
  title: (launch: AuditLaunch) => (launch.announced ? 'Votre site arrive. Soyez trouvé dès le premier jour.' : 'Votre site est encore caché à Google.'),
  words: (words: number) => `Votre page d’accueil comptait ${count(words)} ${words > 1 ? 'mots' : 'mot'} : c’est tout ce que Google pouvait y lire.`,
  studyTitle: 'Pourquoi s’y prendre maintenant',
  studyLabel: 'Dans Google',
  stepsTitle: 'À avoir prêt le jour de l’ouverture',
  toolIntro: 'Sur ordinateur et sur téléphone, relié à votre site.',
  toolValidate: 'Vous relisez, vous validez.',
  actionTitle: 'On prépare votre ouverture ?',
  actionBody: 'CNX Solutions crée des sites, des logiciels et des applications, et les fait remonter dans Google. Répondez à notre e-mail avec votre date d’ouverture, ou écrivez-nous :',
} as const
