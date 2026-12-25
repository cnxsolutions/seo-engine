// ─────────────────────────────────────────────────────────────────────────────
// How the « Mots-clés » screen words a subject (M4, MOT-8)
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────

import type { Competition } from '@/src/core/domain/keywords/planner'
import { parisTime, PLANNER_PASSES, type ParisTime, type QueuePlace } from '@/src/core/domain/keywords/queue'
import type { SearchIntent } from '@/src/core/domain/keywords/score'
import type { KeywordOrigin } from '@/src/core/domain/keywords/seeds'
import type { CampaignKeywords, SearchProgress, StoredKeyword, StoredSubject, SubjectStatus } from './campaign-store'

export const INTENT_LABELS: Readonly<Record<SearchIntent, string>> = {
  transactional: 'Veut acheter ou faire faire',
  local: 'Cherche dans une ville',
  commercial: 'Compare avant d’acheter',
  informational: 'Se renseigne',
}

const COMPETITION_LABELS: Readonly<Record<Competition, string | null>> = {
  low: 'peu d’annonceurs',
  medium: 'annonceurs moyennement nombreux',
  high: 'beaucoup d’annonceurs',
  unknown: null,
}

export const ORIGIN_LABELS: Readonly<Record<KeywordOrigin, string>> = {
  request: 'demandé par le client',
  seed: 'mot-clé de la campagne',
  offer: 'service de la fiche offre',
  search_console: 'vu dans Search Console',
  suggestion: 'suggestion de Google ou Bing',
  google_ads: 'proposé par Google Ads',
}

const number = new Intl.NumberFormat('fr-FR')

/** « 100 à 1 000 recherches par mois », « au moins 150 recherches par mois », « volume inconnu ». */
export function volumeLabel({ volume_low: low, volume_high: high, volume_source: source }: Pick<StoredKeyword, 'volume_low' | 'volume_high' | 'volume_source'>): string {
  if (low === null || high === null) return 'volume inconnu'
  if (source === 'search_console') return `au moins ${number.format(low)} recherche${low > 1 ? 's' : ''} par mois (Search Console)`
  const range = low === high ? number.format(low) : `${number.format(low)} à ${number.format(high)}`
  return `${range} recherches par mois en France (Google Ads)`
}

/** The facts of a subject on one line: how much it is searched, what for, who pays for it. */
export function subjectFacts(subject: StoredSubject): string {
  return [volumeLabel(subject), INTENT_LABELS[subject.intent].toLowerCase(), subject.competition && COMPETITION_LABELS[subject.competition]]
    .filter(Boolean)
    .join(' · ')
}

export type SubjectView = 'proposed' | 'validated' | 'published' | 'covered' | 'discarded'

const VIEW_OF: Readonly<Record<SubjectStatus, SubjectView>> = {
  proposed: 'proposed',
  validated: 'validated',
  planned: 'validated',
  published: 'published',
  covered: 'covered',
  discarded: 'discarded',
}

export const viewOf = (subject: Pick<StoredSubject, 'status'>): SubjectView => VIEW_OF[subject.status]

/** A subject at the plan, published or covered by a page is no longer the operator's to decide (R4). */
export const isDecidable = (subject: Pick<StoredSubject, 'status'>): boolean =>
  subject.status === 'proposed' || subject.status === 'validated' || subject.status === 'discarded'

/** One page rarely answers more searches than that; a longer list is a wrong click. The one kept is counted. */
export const MAX_MERGED_SUBJECTS = 20

/** The address of a page of the site, or null when the site's own is unusable. A site is often typed without « https:// ». */
export function pageUrl(siteUrl: string | null, path: string): string | null {
  if (!siteUrl) return null
  try {
    return new URL(path, /^https?:\/\//i.test(siteUrl) ? siteUrl : `https://${siteUrl}`).toString()
  } catch {
    return null
  }
}

export interface ResearchState {
  tone: 'info' | 'good' | 'critical'
  title: string
  body: string | null
  /** Something is still to come: the screen reads again by itself. */
  running: boolean
}

const DAY_MS = 86_400_000
const MOMENTS = [
  { until: 12 * 60, today: 'ce matin', tomorrow: 'demain matin', later: 'au matin' },
  { until: 18 * 60, today: 'cet après-midi', tomorrow: 'demain après-midi', later: 'dans l’après-midi' },
  { until: 24 * 60, today: 'ce soir', tomorrow: 'demain soir', later: 'au soir' },
] as const

const midnight = (day: string) => new Date(`${day}T00:00:00Z`)
const daysUntil = (day: string, now: Date) => Math.round((midnight(day).getTime() - midnight(parisTime(now).day).getTime()) / DAY_MS)
/** « vendredi 25 décembre » */
export const longDay = (day: string) => midnight(day).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

/** « ce soir », « demain matin », « lundi 28 décembre au soir »: a forecast is no more precise than that. */
export function whenLabel({ day, minutes }: ParisTime, now: Date): string {
  const moment = MOMENTS.find(({ until }) => minutes < until) ?? MOMENTS[2]
  const days = daysUntil(day, now)
  if (days <= 0) return moment.today
  if (days === 1) return moment.tomorrow
  return `${longDay(day)} ${moment.later}`
}

/** « aujourd’hui », « demain », « lundi 28 décembre ». */
export function dayLabel(day: string, now: Date): string {
  const days = daysUntil(day, now)
  if (days <= 0) return 'aujourd’hui'
  return days === 1 ? 'demain' : longDay(day)
}

/** « 9 h », « 21 h 20 ». */
export const clockLabel = (minutes: number): string =>
  `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${String(minutes % 60).padStart(2, '0')}` : ''}`

export const rankLabel = ({ rank }: Pick<QueuePlace, 'rank'>): string => `${rank === 1 ? '1re' : `${rank}e`} dans la file`

function waitingState({ total, waiting, retrying, failed, place, stopped }: SearchProgress, now: Date): ResearchState {
  if (stopped) {
    return {
      tone: 'critical',
      running: true,
      title: 'Recherche arrêtée : Google demande de se reconnecter',
      body: 'Aucune recherche ne part, pour aucune campagne. Reprenez depuis Performances, onglet Indexation.',
    }
  }
  const answered = total - waiting - failed
  const title = place?.ready
    ? `Sujets prévus ${whenLabel(place.ready, now)}, ${rankLabel(place)}`
    : 'Dernière recherche en cours dans Google Ads'
  const body = [
    answered === 0 ? 'Google Ads n’a encore répondu à aucune recherche.' : `Google Ads a répondu à ${answered} recherche${answered > 1 ? 's' : ''} sur ${total}.`,
    retrying === 1 && 'Une est restée sans réponse : l’outil la redemande une fois.',
    retrying > 1 && `${retrying} sont restées sans réponse : l’outil les redemande une fois.`,
    `L’outil le consulte ${PLANNER_PASSES.length} fois par jour, une recherche à la fois pour toutes les campagnes : la date prévue peut bouger.`,
  ]
  return { tone: 'info', running: true, title, body: body.filter(Boolean).join(' ') }
}

/** The searches Google Ads never answered, while the others are still awaited; null when there is none. */
export function unansweredSearches({ research, searches }: Pick<CampaignKeywords, 'research' | 'searches'>): { title: string; body: string } | null {
  const { failed } = searches
  if (research?.status !== 'searching' || failed === 0) return null
  return {
    title: failed > 1 ? `${failed} recherches sont restées sans réponse de Google Ads` : 'Une recherche est restée sans réponse de Google Ads',
    body: `Sans ${failed > 1 ? 'elles' : 'elle'}, la liste des sujets peut être incomplète.`,
  }
}

/** Where the research stands, in words; null before the first one. */
export function researchState({ research, searches }: Pick<CampaignKeywords, 'research' | 'searches'>, now: Date): ResearchState | null {
  if (!research) return null
  switch (research.status) {
    case 'searching':
      return searches.waiting > 0
        ? waitingState(searches, now)
        : { tone: 'info', running: true, title: 'Volumes lus, classement dans quelques minutes', body: null }
    case 'building':
      return { tone: 'info', running: true, title: 'Classement des mots-clés en cours', body: 'Une minute environ. Vous pourrez ensuite valider et écarter à nouveau.' }
    case 'failed':
      return { tone: 'critical', running: false, title: 'La recherche n’a pas abouti', body: research.detail }
    case 'built': {
      const { found, studied } = research.summary
      const counts = found === undefined || studied === undefined ? '' : `${number.format(found)} mots-clés trouvés, ${number.format(studied)} étudiés.`
      const subjects = research.subjects_count ?? 0
      if (subjects === 0) {
        return { tone: 'info', running: false, title: 'Aucun sujet retenu', body: `${counts} L’onglet « Écartés » dit pourquoi.`.trim() }
      }
      return { tone: 'good', running: false, title: `${number.format(subjects)} sujet${subjects > 1 ? 's' : ''} trouvé${subjects > 1 ? 's' : ''}`, body: counts || null }
    }
  }
}

export interface KeywordStep {
  title: string
  body: string | null
  action: { label: string; screen: 'offre' | 'mots-cles' }
  /** The operator is awaited, not the research. */
  yours: boolean
}

/** What a campaign waits for before it has something to write, in words: a line of the site's « Mots-clés » tab. */
export function keywordStep(campaign: Pick<CampaignKeywords, 'offerValidated' | 'research' | 'searches' | 'subjects'>, now: Date): KeywordStep {
  const { proposed, validated } = campaign.subjects
  const state = researchState(campaign, now)
  const unanswered = unansweredSearches(campaign)
  const step = (title: string, body: string | null, label: string, yours = true): KeywordStep =>
    ({ title, body, action: { label, screen: 'mots-cles' }, yours })

  if (proposed > 0) {
    return step(`${number.format(proposed)} sujet${proposed > 1 ? 's' : ''} à décider`, state?.running ? state.title : null, 'Choisir les sujets')
  }
  if (!campaign.offerValidated) {
    return {
      title: 'Fiche offre à valider',
      body: 'Elle dit ce que vend l’entreprise. Sans elle, aucune recherche ne part.',
      action: { label: 'Ouvrir la fiche offre', screen: 'offre' },
      yours: true,
    }
  }
  if (!state) return step('Aucune recherche lancée', 'Elle dit ce que les clients cherchent dans Google, et combien ils sont.', 'Lancer la recherche')
  if (unanswered) return step(unanswered.title, `${unanswered.body} ${state.title}.`, 'Voir et relancer')
  if (state.running) return step(state.title, state.tone === 'critical' ? state.body : 'Les sujets à choisir arriveront ici.', 'Suivre la recherche', state.tone === 'critical')
  if (validated > 0) return step(`${number.format(validated)} sujet${validated > 1 ? 's' : ''} validé${validated > 1 ? 's' : ''}`, null, 'Voir les sujets', false)
  if (state.tone === 'critical') return step(state.title, state.body, 'Relancer la recherche')
  return step('Aucun sujet en attente', 'Relancez la recherche, ou reprenez un sujet écarté.', 'Ouvrir les mots-clés')
}
