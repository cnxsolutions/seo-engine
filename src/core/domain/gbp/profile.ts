// ─────────────────────────────────────────────────────────────────────────────
// A Google profile, as the tool keeps it (F1) — Pure
// docs/cadrage-fiches-google.md, R1 to R7
// ─────────────────────────────────────────────────────────────────────────────

import { parisTime } from '@/src/core/domain/keywords/queue'

/** What the server's Chrome answered (indexer/src/profile-screen.ts, compared by its contract test). */
export type ProfileOutcome = 'ok' | 'no_access' | 'login_required' | 'challenge' | 'failed'

export const PROFILE_OUTCOMES: readonly ProfileOutcome[] = ['ok', 'no_access', 'login_required', 'challenge', 'failed']

/** Google wants a person: every Chrome action stops until someone signs in again (R3). */
export function wantsAPerson(outcome: string): outcome is 'login_required' | 'challenge' {
  return outcome === 'login_required' || outcome === 'challenge'
}

export interface ListedProfile {
  listing: string
  feature: string
  name: string
  address: string | null
  verified: boolean
}

export interface ReadReview {
  key: string
  author: string | null
  rating: number
  text: string | null
  reviewedOn: string | null
  replied: boolean
}

export interface Figure {
  value: number
  /** Percent against the same months a year before; null when Google compares with nothing. */
  change: number | null
}

export interface SearchTerm {
  term: string
  count: number
  /** Google only says « moins de count ». */
  under: boolean
}

export interface ProfileReading {
  rating: number | null
  reviewCount: number | null
  reviews: ReadReview[]
  period: { from: string; to: string } | null
  views: Figure | null
  interactions: Figure | null
  calls: number | null
  directions: number | null
  websiteClicks: number | null
  months: Array<{ month: string; interactions: number }>
  searches: SearchTerm[]
  searchesTotal: number | null
}

// ─── Once a week, the same day ───────────────────────────────────────────────

/** Tuesday: shops closed on Monday are open, and Google Maps ranks what is open higher. */
const MEASURE_WEEKDAY = 2

/** The Tuesday that opened the week under way, in Paris. */
export function measureWeek(now: Date): string {
  const today = new Date(`${parisTime(now).day}T00:00:00Z`)
  today.setUTCDate(today.getUTCDate() - ((today.getUTCDay() - MEASURE_WEEKDAY + 7) % 7))
  return today.toISOString().slice(0, 10)
}

/**
 * Due once a week, from Tuesday on: a day missed (Google unreachable, Chrome
 * taken) is caught up the next one, never twice in a day.
 */
export function isDueThisWeek(doneAt: string | null, triedAt: string | null, now: Date): boolean {
  const dayOf = (moment: string) => parisTime(new Date(moment)).day
  if (triedAt && dayOf(triedAt) === parisTime(now).day) return false
  return !doneAt || dayOf(doneAt) < measureWeek(now)
}

// ─── What is kept of a reading ───────────────────────────────────────────────

const lastDayOf = (month: string) => {
  const [year, index] = month.split('-').map(Number)
  return new Date(Date.UTC(year, index, 0)).toISOString().slice(0, 10)
}

/** The columns of `gbp_measures`: what Google did not show stays empty, never zero (R6). */
export function measureOf(reading: ProfileReading) {
  return {
    rating: reading.rating,
    review_count: reading.reviewCount,
    period_from: reading.period && `${reading.period.from}-01`,
    period_to: reading.period && lastDayOf(reading.period.to),
    views: reading.views?.value ?? null,
    views_change: reading.views?.change ?? null,
    interactions: reading.interactions?.value ?? null,
    interactions_change: reading.interactions?.change ?? null,
    calls: reading.calls,
    directions: reading.directions,
    website_clicks: reading.websiteClicks,
    months: reading.months,
    searches: reading.searches,
    searches_total: reading.searchesTotal,
  }
}
