// ─────────────────────────────────────────────────────────────────────────────
// What the screens say of a Google profile (F1) — Pure
// ─────────────────────────────────────────────────────────────────────────────
//
// « Réglages » says where the profile stands, « Résultats » what it brings: one
// sentence, three figures. What Google did not show is said to be unknown,
// never told as nobody (R6), and a figure always says the months it covers.

import type { ConnectionLine } from '@/lib/google/connection-state'
import { counted } from '@/lib/home/state'
import { pastDayLabel } from '@/lib/keywords/labels'
import type { Measure, Profile, Review } from './profile-store'

const decimal = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const whole = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

export const stars = (rating: number) => `${decimal.format(rating)} sur 5`

/** At or under this, a review is read by the next customer before the others. */
export const LOW_RATING = 3

export const isLow = ({ rating }: Pick<Review, 'rating'>) => rating <= LOW_RATING
export const awaitsReply = ({ replied, set_aside_at: aside }: Pick<Review, 'replied' | 'set_aside_at'>) => !replied && !aside

/** What became of a review, as its line says it. */
export const replyLabel = ({ replied, set_aside_at: aside }: Pick<Review, 'replied' | 'set_aside_at'>): string => (replied ? 'Répondu' : aside ? 'Laissé sans réponse' : 'Sans réponse')

/** The address where the owner answers: the profile's own screen, on the account that manages it. */
export const replyAddress = ({ listing }: Pick<Profile, 'listing'>) => `https://www.google.com/local/business/${listing}/customers/reviews?hl=fr`

// ─── Réglages ────────────────────────────────────────────────────────────────

export function profileLine(profile: Profile, measure: Pick<Measure, 'rating' | 'review_count'> | null, now: Date): ConnectionLine {
  const who = profile.address_line ? `${profile.business_name}, ${profile.address_line}.` : `${profile.business_name}.`
  const known = measure?.rating && measure.review_count ? ` ${stars(measure.rating)} d’après ${measure.review_count === 1 ? 'un avis' : `${whole.format(measure.review_count)} avis`}.` : ''
  const read = profile.last_synced_at ? pastDayLabel(profile.last_synced_at, now) : null

  if (profile.read_outcome === 'no_access') {
    return { tone: 'critical', label: 'Accès perdu', text: `${who} Le compte Google de l’outil n’a plus accès à cette fiche : redonnez-lui le rôle d’administrateur.` }
  }
  if (!profile.verified) {
    return { tone: 'warning', label: 'Pas validée', text: `${who} Google attend que son propriétaire la valide : d’ici là, il n’en donne ni les vues ni les interactions.` }
  }
  if (!read) {
    return profile.read_outcome && profile.read_outcome !== 'ok'
      ? { tone: 'warning', label: 'Pas encore lue', text: `${who} La première lecture n’a pas abouti. Relancez-la, ou laissez l’outil réessayer demain matin.` }
      : { tone: 'info', label: 'Pas encore lue', text: `${who} Lancez la première lecture : une demi-minute suffit.` }
  }
  if (profile.read_outcome && profile.read_outcome !== 'ok') {
    return { tone: 'warning', label: 'Lecture en échec', text: `${who}${known} La dernière lecture n’a pas abouti : ces chiffres datent de la précédente, ${read}. L’outil réessaie chaque matin.` }
  }
  return { tone: 'good', label: 'Reliée', text: `${who}${known} Lue ${read}, puis chaque mardi.` }
}

/** The profile this site most likely has: its own address or name in the profile's. Null rather than a guess. */
export function suggestedProfile(site: { name: string; url: string }, profiles: readonly Profile[]): string | null {
  const free = profiles.filter(({ site_id: taken, verified }) => !taken && verified)
  const host = compact(site.url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/[./][^/]*(\/.*)?$/, ''))
  const name = compact(site.name)
  const alike = (wanted: string, { business_name: called }: Profile) => {
    const known = compact(called)
    return Math.min(wanted.length, known.length) >= 4 && (known.includes(wanted) || wanted.includes(known))
  }
  const found = [free.filter((profile) => alike(host, profile)), free.filter((profile) => alike(name, profile))].find((matches) => matches.length === 1)
  return found?.[0].id ?? null
}

const compact = (text: string) => text.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()

/** What the operator reads when a gesture on a profile did not go through. */
export const GESTURE_PROBLEMS = {
  off: 'Le navigateur du serveur n’est pas installé ici : cette lecture n’existe qu’en production.',
  stopped: 'Google demande de se reconnecter : plus rien ne se lit avant. L’accueil dit comment faire.',
  login_required: 'Google vient de demander de se reconnecter. L’accueil dit comment faire.',
  challenge: 'Google vient de demander une vérification. L’accueil dit comment faire.',
  busy: 'L’outil est déjà en train de lire Google pour autre chose. Réessayez dans quelques minutes.',
  no_access: 'Le compte Google de l’outil n’a pas accès à cette fiche.',
  failed: 'Google n’a pas montré l’écran attendu. Rien n’a été changé : réessayez dans quelques minutes.',
} as const

// ─── Résultats ───────────────────────────────────────────────────────────────

export interface ProfileFigure {
  value: string
  label: string
  hint: string
}

export interface ProfileCard {
  sentence: string
  figures: ProfileFigure[]
  note: string
}

const reviewsLabel = (count: number) => (count > 1 ? `${whole.format(count)} avis` : count === 1 ? 'Un avis' : 'Aucun avis')

/** « 17 % de plus qu’il y a un an »; beyond three times, a percentage says nothing any more. */
export function changeLabel(change: number | null): string | null {
  if (change === null) return null
  if (change >= 200) return `${whole.format(1 + change / 100)} fois plus qu’il y a un an`
  const rounded = Math.round(Math.abs(change))
  if (rounded === 0) return 'autant qu’il y a un an'
  return `${whole.format(rounded)} % de ${change > 0 ? 'plus' : 'moins'} qu’il y a un an`
}

const NEW_REVIEW_DAYS = 7
/** Under this, a change is noise: the sentence does not make an event of it. */
const NOTABLE_CHANGE = 10

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

function headSentence(measure: Measure, reviews: readonly Review[]): string {
  const low = reviews.filter((review) => isLow(review) && awaitsReply(review)).length
  if (low > 0) return low > 1 ? `${whole.format(low)} avis de ${LOW_RATING} étoiles ou moins sont sans réponse.` : `Un avis de ${LOW_RATING} étoiles ou moins est sans réponse.`

  const recent = reviews.filter(({ reviewed_on: day }) => day && daysBetween(day, measure.measured_on) <= NEW_REVIEW_DAYS).length
  if (recent > 0) return recent > 1 ? `${whole.format(recent)} nouveaux avis en une semaine.` : 'Un nouvel avis cette semaine.'

  const change = measure.interactions_change
  if (change !== null && Math.abs(change) >= NOTABLE_CHANGE) {
    return change > 0 ? `Elle fait agir plus de monde : ${changeLabel(change)}.` : `Elle fait agir moins de monde : ${changeLabel(change)}.`
  }
  const waiting = reviews.filter(awaitsReply).length
  if (waiting > 0) return waiting > 1 ? `${whole.format(waiting)} avis sont sans réponse.` : 'Un avis est sans réponse.'
  return 'Rien à signaler : aucun avis n’attend de réponse.'
}

export function profileCard(measure: Measure, reviews: readonly Review[], now: Date): ProfileCard {
  const waiting = reviews.filter(awaitsReply).length
  const count = measure.review_count
  const done = [
    measure.calls !== null && counted(measure.calls, 'appel'),
    measure.directions !== null && counted(measure.directions, 'itinéraire'),
    measure.website_clicks !== null && `${counted(measure.website_clicks, 'visite')} du site`,
  ].filter((part) => part !== false)

  return {
    sentence: headSentence(measure, reviews),
    figures: [
      {
        value: measure.rating === null ? '—' : stars(measure.rating),
        label: count === null ? 'Avis' : reviewsLabel(count),
        hint: reviews.length === 0 ? 'Aucun avis lu' : waiting === 0 ? 'Aucun n’attend de réponse' : `${whole.format(waiting)} sans réponse`,
      },
      { value: figure(measure.views), label: 'Vues de la fiche', hint: hint(measure.views, changeLabel(measure.views_change)) },
      { value: figure(measure.interactions), label: 'Interactions', hint: done.join(', ') || hint(measure.interactions, null) },
    ],
    note: [periodLabel(measure), `Lue ${pastDayLabel(`${measure.measured_on}T12:00:00Z`, now)}.`].filter(Boolean).join(' '),
  }
}

const figure = (value: number | null) => (value === null ? '—' : whole.format(value))
const hint = (value: number | null, change: string | null) => change ?? (value === null ? 'Google ne les donne pas' : 'Pas encore de comparaison')

/** « Vues et interactions de juillet à décembre 2026. » */
export function periodLabel({ period_from: from, period_to: to }: Pick<Measure, 'period_from' | 'period_to'>): string | null {
  if (!from || !to) return null
  const month = (day: string, year: boolean) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', ...(year && { year: 'numeric' }), timeZone: 'UTC' })
  const since = (name: string) => (/^[aeiou]/.test(name) ? `d’${name}` : `de ${name}`)
  if (from.slice(0, 7) === to.slice(0, 7)) return `Vues et interactions ${since(month(to, true))}.`
  return `Vues et interactions ${since(month(from, from.slice(0, 4) !== to.slice(0, 4)))} à ${month(to, true)}.`
}

// ─── The reviews, one by one ─────────────────────────────────────────────────

export const REVIEW_FILTERS = [
  { id: 'sans-reponse', label: 'À répondre' },
  { id: 'tous', label: 'Tous' },
] as const

export type ReviewFilter = (typeof REVIEW_FILTERS)[number]['id']

export const readReviewFilter = (value: string | undefined): ReviewFilter => REVIEW_FILTERS.find(({ id }) => id === value)?.id ?? 'sans-reponse'

export const countReviews = (reviews: readonly Review[]): Record<ReviewFilter, number> => ({ 'sans-reponse': reviews.filter(awaitsReply).length, tous: reviews.length })

/** Those that wait for an answer: the low ones first, then the most recent. The whole list: the most recent first. */
export function filterReviews(reviews: readonly Review[], filter: ReviewFilter): Review[] {
  if (filter === 'tous') return [...reviews]
  return reviews.filter(awaitsReply).sort((a, b) => Number(isLow(b)) - Number(isLow(a)) || (b.reviewed_on ?? '').localeCompare(a.reviewed_on ?? ''))
}
