// ─────────────────────────────────────────────────────────────────────────────
// How a subject and its research are worded, wherever they show (M4, MOT-8)
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────

import type { Competition } from '@/src/core/domain/keywords/planner'
import { parisTime, PLANNER_PASSES, type ParisTime, type QueuePlace } from '@/src/core/domain/keywords/queue'
import { UNKNOWN_VOLUME_REASON, type SearchIntent } from '@/src/core/domain/keywords/score'
import type { KeywordOrigin } from '@/src/core/domain/keywords/seeds'
import type { CampaignKeywords, SearchProgress, StoredKeyword, StoredSubject } from './campaign-store'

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

/** Who types it, and what a page may expect from them. */
const INTENT_SENTENCES: Readonly<Record<SearchIntent, string>> = {
  transactional: 'Ces personnes veulent acheter ou faire faire.',
  local: 'Ces personnes cherchent dans une ville précise.',
  commercial: 'Ces personnes comparent avant d’acheter.',
  informational: 'Ces personnes se renseignent : peu deviennent clientes tout de suite.',
}

/** Why a page on this search is worth writing, or not: the intent, then what moved its place in the list. */
export function whyLabel({ intent, score_parts: { reasons = [] } }: Pick<StoredSubject, 'intent' | 'score_parts'>): string {
  return [INTENT_SENTENCES[intent], ...reasons.filter((reason) => reason !== UNKNOWN_VOLUME_REASON)].join(' ')
}

const COMPETITION_LABELS: Readonly<Record<Competition, string | null>> = {
  low: 'peu d’annonceurs dans Google',
  medium: 'quelques annonceurs dans Google',
  high: 'beaucoup d’annonceurs dans Google',
  unknown: null,
}

/** The figure that orders the list, and who pays for this search. */
export const noteLabel = ({ score, competition }: Pick<StoredSubject, 'score' | 'competition'>): string =>
  [`Note ${score}`, competition && COMPETITION_LABELS[competition]].filter(Boolean).join(', ')

/** How much it is searched, as a figure and what it counts. */
export function volumeFigure({ volume_low: low, volume_high: high, volume_source: source }: Pick<StoredKeyword, 'volume_low' | 'volume_high' | 'volume_source'>): { value: string; unit: string } {
  if (low === null || high === null) return { value: 'Inconnu', unit: 'Google ne donne pas de volume' }
  if (source === 'search_console') return { value: `Au moins ${number.format(low)}`, unit: 'par mois, vu sur votre site' }
  return { value: low === high ? number.format(low) : `${number.format(low)} à ${number.format(high)}`, unit: 'recherches par mois en France' }
}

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

/** « aujourd’hui », « hier », « le 24 décembre ». */
export function pastDayLabel(iso: string, now: Date): string {
  const { day } = parisTime(new Date(iso))
  const days = daysUntil(day, now)
  if (days >= 0) return 'aujourd’hui'
  return days === -1 ? 'hier' : `le ${midnight(day).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' })}`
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
      body: 'Aucune recherche ne part, pour aucune campagne. Reprenez depuis Résultats, « Les pages du site dans Google ».',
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

/** Where the research stands, in words; null before the first one. */
export function researchState({ research, searches }: Pick<CampaignKeywords, 'research' | 'searches'>, now: Date): ResearchState | null {
  if (!research) return null
  switch (research.status) {
    case 'searching':
      return searches.waiting > 0
        ? waitingState(searches, now)
        : { tone: 'info', running: true, title: 'Volumes lus, classement dans quelques minutes', body: null }
    case 'building':
      return { tone: 'info', running: true, title: 'Classement des mots-clés en cours', body: 'Une minute environ. Vous pourrez ensuite choisir à nouveau.' }
    case 'failed':
      return { tone: 'critical', running: false, title: 'La recherche n’a pas abouti', body: research.detail }
    case 'built': {
      const { found, studied } = research.summary
      const counts = found === undefined || studied === undefined ? '' : `${number.format(found)} mots-clés trouvés, ${number.format(studied)} étudiés.`
      const subjects = research.subjects_count ?? 0
      if (subjects === 0) {
        return { tone: 'info', running: false, title: 'Aucun sujet retenu', body: `${counts} Les recherches écartées, plus bas, disent pourquoi.`.trim() }
      }
      return { tone: 'good', running: false, title: `${number.format(subjects)} sujet${subjects > 1 ? 's' : ''} trouvé${subjects > 1 ? 's' : ''}`, body: counts || null }
    }
  }
}
