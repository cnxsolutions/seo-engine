// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what the first one has more than the prospect
// docs/cadrage-leads.md § P9, rules A2, A5, A6, A8 (P9b)
// ─────────────────────────────────────────────────────────────────────────────
//
// The part of the audit the owner asked for: the prospect beside the first one
// on Google Maps, figure against figure. A row exists only when the first one's
// figure was read, and a figure Google did not show is « unknown », never zero.
//
// `behind` is a gap a customer sees, not a quibble: 100 reviews against 130, or
// 4.8 against 4.9, are even. These are the only gaps an e-mail may name (A5),
// and without one there is no e-mail (`emailGaps`).
//
// The words live with the screens (lib/leads/audit-rival-text.ts).
//
// Pure: no network, no database.

import { sortChecks, type AuditCheck, type AuditPlace, type AuditReport, type CheckId, type Verdict } from './audit'
import { customersFrom, type Customers } from './demand'

export type Side = 'behind' | 'even' | 'ahead' | 'unknown'
export type RowId = 'place' | 'reviews' | 'rating' | 'pages' | 'display'

/** `own` null: not known — or no rank at all, for the place. */
export interface ComparedRow {
  id: RowId
  side: Side
  own: number | null
  rival: number
}

/** Half as many, or fewer: a customer sees the difference. */
const HALF = 2
const RATING_GAP = 0.3
/** Google's own line between a good and a slow display, in milliseconds. */
export const GOOD_DISPLAY_MS = 2_500
/** And the one above which it is poor. */
const POOR_DISPLAY_MS = 4_000
const DISPLAY_GAP_MS = 1_000
/** Google shows three establishments above its results. */
const SHOWN_FIRST = 3
/** Google's own line under which a score is poor. */
export const POOR_SCORE = 50

/** Without a profile there is no review: the one case where nothing read means zero. */
export function ownReviews(place: AuditPlace): number | null {
  return place.outcome === 'absent' ? 0 : place.own?.reviews ?? null
}

/** Beside others' reviews, or pages. */
export const more = (own: number | null, rival: number): Side => {
  if (own === null) return 'unknown'
  if (own >= rival) return 'ahead'
  return own * HALF <= rival ? 'behind' : 'even'
}

/** The rows of « vous face à … », in the order they are read; empty without a first one. */
export function comparedRows({ place, rival, checks, test }: AuditReport): ComparedRow[] {
  if (!place || !rival) return []
  const rows: ComparedRow[] = [{ id: 'place', side: placeSide(place, rival.rank), own: place.rank, rival: rival.rank }]

  const reviews = ownReviews(place)
  if (rival.reviews !== null) rows.push({ id: 'reviews', side: more(reviews, rival.reviews), own: reviews, rival: rival.reviews })

  const rating = place.own?.rating ?? null
  if (rating !== null && rival.rating !== null) {
    rows.push({ id: 'rating', side: rating >= rival.rating ? 'ahead' : rival.rating - rating >= RATING_GAP ? 'behind' : 'even', own: rating, rival: rival.rating })
  }

  const pages = checks.find((check) => check.id === 'pages')?.value ?? null
  if (rival.pages !== null && pages !== null) rows.push({ id: 'pages', side: more(pages, rival.pages), own: pages, rival: rival.pages })

  const display = test?.mainContentMs ?? null
  const rivalDisplay = rival.test?.mainContentMs ?? null
  if (display !== null && rivalDisplay !== null) rows.push({ id: 'display', side: displaySide(display, rivalDisplay), own: display, rival: rivalDisplay })
  return rows
}

function placeSide({ outcome, rank }: AuditPlace, rivalRank: number): Side {
  if (outcome === 'unsure') return 'unknown'
  return rank !== null && rank < rivalRank ? 'ahead' : 'behind'
}

function displaySide(own: number, rival: number): Side {
  if (own <= GOOD_DISPLAY_MS || own <= rival) return 'ahead'
  return own - rival >= DISPLAY_GAP_MS ? 'behind' : 'even'
}

/** What a customer sees the first one has more: the proven gaps (A5). */
export const provenGaps = (report: AuditReport): ComparedRow[] => comparedRows(report).filter((row) => row.side === 'behind')

/**
 * What an e-mail may be written on (P9c), the first being its subject; none, no
 * e-mail. Whoever comes first has nothing to envy, and a second or third place,
 * shown with the first, is a gap only beside another.
 */
export function emailGaps(report: AuditReport): ComparedRow[] {
  const rank = report.place?.rank ?? null
  if (rank === 1) return []
  return provenGaps(report).filter((row) => row.id !== 'place' || rank === null || rank > SHOWN_FIRST)
}

/**
 * How many things an e-mail can be written on, kept with the audit: the night
 * prepares nothing on zero (A5). A site about to open is one by itself (P10).
 */
export const reasonsToWrite = (report: AuditReport): number => (report.launch ? 1 : 0) + emailGaps(report).length

/**
 * The customers one of the first three places can bring (A7). Null without a
 * figure from Google, and for whoever already has one of them.
 */
export function customersAtStake({ place, demand }: AuditReport): Customers | null {
  const shown = place?.rank != null && place.rank <= SHOWN_FIRST
  return place && demand && !shown ? customersFrom(demand) : null
}

// ─── What to say first ───────────────────────────────────────────────────────

/**
 * `hidden`: a sound site nobody finds; `absent`: no profile; `unlisted`: a
 * profile, but not in the results; `first`, `shown`, `below`: where it ranks;
 * `unsure`: nothing said of the prospect; `site`: no search was made.
 */
export type Headline = 'hidden' | 'absent' | 'unlisted' | 'first' | 'shown' | 'below' | 'unsure' | 'site'

export function headlineOf(report: AuditReport): Headline {
  const { place } = report
  if (!place) return 'site'
  if (place.outcome === 'absent') return isSound(report) ? 'hidden' : 'absent'
  if (place.outcome === 'unranked') return 'unlisted'
  if (place.outcome === 'unsure' || place.rank === null) return 'unsure'
  if (place.rank === 1) return 'first'
  return place.rank <= SHOWN_FIRST ? 'shown' : 'below'
}

/**
 * What there is to say of the home: our checks, and the display Google measured.
 * Its test says more of the speed than our one read, which is then only kept
 * when the server was slow: the page never says « rien à corriger » under a
 * display Google finds slow.
 */
export function homeChecks({ checks, test }: AuditReport): AuditCheck[] {
  if (!test) return [...checks]
  const ours = checks.filter((check) => check.id !== 'speed' || check.verdict !== 'ok')
  return test.mainContentMs === null ? ours : sortChecks([...ours, { id: 'display', verdict: displayVerdict(test.mainContentMs), value: test.mainContentMs }])
}

/** On the tenth of a second the page shows: « 2,5 s » is what Google advises, not more. */
function displayVerdict(ms: number): Verdict {
  const shown = Math.round(ms / 100) * 100
  if (shown <= GOOD_DISPLAY_MS) return 'ok'
  return shown <= POOR_DISPLAY_MS ? 'warn' : 'bad'
}

const isSlow = ({ test }: AuditReport): boolean =>
  test !== null && ((test.speed !== null && test.speed < POOR_SCORE) || (test.mainContentMs !== null && displayVerdict(test.mainContentMs) === 'bad'))

/** Nothing to fix on the home, and Google's test does not say otherwise. */
export function isSound(report: AuditReport): boolean {
  return homeChecks(report).every((check) => check.verdict === 'ok') && !isSlow(report)
}

// ─── What to do first ────────────────────────────────────────────────────────

export type StepId = 'indexable' | 'create_profile' | 'complete_profile' | 'reviews' | 'mobile' | 'pages' | 'title' | 'speed'
const STEPS = 3

/** Three gestures at most, the one that brings the most customers first. */
export function firstSteps(report: AuditReport): StepId[] {
  const { place, checks } = report
  const behind = new Set(provenGaps(report).map((row) => row.id))
  const toFix = (id: CheckId) => checks.some((check) => check.id === id && check.verdict !== 'ok')
  const steps: Array<[StepId, boolean]> = [
    ['indexable', toFix('indexable')],
    ['create_profile', place?.outcome === 'absent'],
    ['complete_profile', place?.outcome === 'unranked' || (place?.rank ?? 0) > SHOWN_FIRST],
    ['reviews', behind.has('reviews')],
    ['mobile', toFix('mobile')],
    ['pages', behind.has('pages') || toFix('pages')],
    ['title', toFix('title')],
    ['speed', isSlow(report)],
  ]
  return steps.filter(([, needed]) => needed).map(([id]) => id).slice(0, STEPS)
}
