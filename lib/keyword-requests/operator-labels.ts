// ─────────────────────────────────────────────────────────────────────────────
// The words of the operator console for client requests — docs/design.md § 10
// ─────────────────────────────────────────────────────────────────────────────
//
// The console says what the engine concluded, in CNX's words; the client's
// words for the same statuses live in lib/client-space/labels.ts. Never a
// status name, a reason code or a table name on screen.

import { REQUEST_STATUS_TERMS } from '@/lib/glossary'
import type { DecisionProblem, OperatorAction } from '@/src/core/domain/keyword-requests/arbitration'
import type { RequestStatus } from '@/src/core/domain/keyword-requests/lifecycle'

export type QueueTone = 'neutral' | 'info' | 'good' | 'warning'

const STATUS_TONES: Readonly<Record<RequestStatus, QueueTone>> = {
  received: 'neutral',
  review: 'warning',
  deferred: 'info',
  scheduled: 'good',
  in_production: 'good',
  published: 'good',
  covered: 'neutral',
  declined: 'neutral',
  withdrawn: 'neutral',
}

/** The words from the glossary (lib/glossary.ts), the tone from the console. */
export const OPERATOR_STATUS_LABELS = Object.fromEntries(
  (Object.keys(STATUS_TONES) as RequestStatus[]).map((status) => [status, { label: REQUEST_STATUS_TERMS[status].operator, tone: STATUS_TONES[status] }]),
) as Readonly<Record<RequestStatus, { label: string; tone: QueueTone }>>

/** What decided the current status, in a few words. Every code the engine and the console write. */
export const REASON_LABELS: Readonly<Record<string, string>> = {
  ALREADY_PLANNED: 'Déjà prévue',
  ALREADY_WON: 'Déjà gagnée sur Google',
  ALREADY_COVERED: 'Déjà couverte par une page',
  NO_CAMPAIGN: 'Site sans campagne',
  CITY_OUT_OF_AREA: 'Ville hors zone',
  CITY_ON_NATIONAL: 'Ville sur une campagne nationale',
  OUT_OF_TRADE: 'Hors métier, selon l’IA',
  UNSURE_TRADE: 'Métier incertain, selon l’IA',
  OPINION_UNAVAILABLE: 'Avis de l’IA indisponible',
  NEXT_PERIOD: 'Recevable, pour le prochain calendrier',
  PLANNED: 'Prévue au calendrier',
  PLACED_IN_CYCLE: 'Ajoutée au calendrier en cours',
  PLAN_GUARD: 'Écartée en préparant le calendrier',
  WAITED_TOO_LONG: 'Reportée trois fois',
  PRODUCTION_STOPPED: 'Écriture arrêtée',
  OPERATOR_INTEGRATE: 'À prévoir tout de suite, selon CNX',
  OPERATOR_DEFERRED: 'Reportée par CNX',
  OPERATOR_DECLINED: 'Refusée par CNX',
  OPERATOR_REOPENED: 'Rouverte par CNX',
  NO_SLOT_NOW: 'Pas de place dans le calendrier en cours',
}

export const QUEUE_TEXT = {
  eyebrow: 'Demandes clients',
  title: 'Demandes',
  subtitle: 'Les mots-clés proposés par vos clients depuis leur espace, et ce que l’outil en a conclu. Celles qu’il n’a pas su trancher attendent votre décision.',
  views: { review: 'À examiner', all: 'Toutes' },
  viewsLabel: 'Afficher',
  siteFilter: 'Site',
  allSites: 'Tous les sites',
  filter: 'Filtrer',
  emptyReview: 'Rien à examiner : l’outil a tranché toutes les demandes.',
  emptyAll: 'Aucune demande pour l’instant. Les clients proposent leurs mots-clés depuis leur espace.',
  received: (day: string) => `Reçue le ${day}`,
  wished: (day: string) => `souhaitée pour le ${day}`,
  plannedFor: (day: string) => `Prévue le ${day}`,
  waited: (times: number) => `reportée ${times} fois`,
  noteLabel: 'Note du client',
  viewPage: 'Voir la page',
  pager: 'Demandes, suite',
  previous: 'Précédentes',
  next: 'Suivantes',
  actionsLabel: (keyword: string) => `Décider pour « ${keyword} »`,
  actions: { integrate: 'Prévoir', defer: 'Reporter', decline: 'Refuser…', reopen: 'Rouvrir' } satisfies Record<OperatorAction, string>,
  actionHints: {
    integrate: 'Dans le calendrier en cours si une page prévue peut lui céder la place, sinon en tête du prochain.',
    defer: 'En tête du prochain calendrier.',
    decline: 'Avec un motif que le client lira.',
    reopen: 'De nouveau à examiner.',
  } satisfies Record<OperatorAction, string>,
  integrating: 'L’outil cherche une place parmi les pages prévues : 2 minutes au plus.',
  done: {
    integrate: 'L’outil lui cherche une place.',
    defer: 'Reportée au prochain calendrier.',
    decline: 'Refusée : le client lit votre motif.',
    reopen: 'De nouveau à examiner.',
  } satisfies Record<OperatorAction, string>,
  declineTitle: 'Refuser cette demande ?',
  declineBody: 'Le client lira ce motif tel quel, dans son espace. Écrivez-le pour lui : ce qui ne convient pas, et ce que vous lui proposez.',
  declineLabel: 'Motif pour le client',
  declineConfirm: 'Refuser la demande',
  declineCount: (count: number, max: number) => `${count} / ${max}`,
  problems: {
    not_allowed: 'Cette demande a changé : la file est rechargée.',
    reason_required: 'Écrivez un motif d’au moins 10 caractères : le client le lira.',
    reason_too_long: '500 caractères au plus.',
    no_campaign: 'Ce site n’a pas de campagne : créez-la avant de prévoir ou de reporter une demande.',
  } satisfies Record<DecisionProblem | 'no_campaign', string>,
  changed: 'Cette demande a changé entre-temps : la file est rechargée.',
  failed: 'L’action n’a pas abouti. Réessayez dans un instant.',
} as const
