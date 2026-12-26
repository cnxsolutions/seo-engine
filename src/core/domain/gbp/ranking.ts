// ─────────────────────────────────────────────────────────────────────────────
// Where a profile stands on Google Maps, week after week (F2) — Pure
// docs/cadrage-fiches-google.md, R4, R6, R7
// ─────────────────────────────────────────────────────────────────────────────

import { isDueThisWeek, measureWeek } from './profile'
import { parisTime } from '@/src/core/domain/keywords/queue'

/** What the server's Chrome answered (indexer/src/maps-screen.ts, compared by its contract test). */
export type MapsOutcome = 'ok' | 'challenge' | 'failed'

export const MAPS_OUTCOMES: readonly MapsOutcome[] = ['ok', 'challenge', 'failed']

/** `absent`: not among the results read; `unreadable`: nothing was read, which is not a place (R6). */
export type PositionOutcome = 'found' | 'absent' | 'unreadable'

export interface Point {
  lat: number
  lng: number
}

export interface Position {
  keyword: string
  outcome: PositionOutcome
  rank: number | null
  read: number
  leaders: string[]
}

/** Ten a profile: four minutes of Chrome a week, and a table one reads. The base holds it too (049). */
export const MAX_TRACKED_KEYWORDS = 10

/** Two at a time, so that whoever waits for Chrome gets it within its minute. */
export const MAX_KEYWORDS_PER_CALL = 2

export const MAX_KEYWORD_LENGTH = 80

/** « 12 rue de la Cité, 10000 Troyes, France » → « 10000 Troyes, France »; null when the address names no town. */
export function townOf(address: string | null): string | null {
  const parts = (address ?? '').split(',').map((part) => part.trim()).filter(Boolean)
  const index = parts.findIndex((part) => /^\d{4,5}\s+\p{L}/u.test(part))
  if (index === -1) return null
  return [parts[index], ...parts.slice(index + 1, index + 2)].join(', ')
}

/** « 10000 Troyes, France » → « Troyes », as one says it. */
export const townName = (area: string): string => area.split(',')[0].replace(/^\d{4,5}\s+/, '').trim()

// ─── Once a week ─────────────────────────────────────────────────────────────

/** A measure still running after this was cut: a deploy restarts everything. */
export const MEASURE_LOST_AFTER_MS = 12 * 60 * 1000

export interface MeasureAttempt {
  ranked_tried_at: string | null
  /** `running` while it lasts, then what came of it. */
  ranked_outcome: string | null
}

export const isMeasuring = ({ ranked_outcome: outcome, ranked_tried_at: at }: MeasureAttempt, now: Date): boolean =>
  outcome === 'running' && at !== null && now.getTime() - Date.parse(at) < MEASURE_LOST_AFTER_MS

/** The week opens on Tuesday; a day missed is caught up the next, but never after Google checked who was asking (R3). */
export function isMeasureDue({ ranked_tried_at: at, ranked_outcome: outcome }: MeasureAttempt, now: Date): boolean {
  if (outcome === 'challenge' && at) return parisTime(new Date(at)).day < measureWeek(now)
  return isDueThisWeek(outcome === 'ok' ? at : null, at, now)
}

// ─── Two weeks compared ──────────────────────────────────────────────────────

export interface Measured {
  measured_on: string
  outcome: PositionOutcome
  rank: number | null
  results_read: number
  leaders: string[]
}

export type Movement =
  | { kind: 'first' }
  | { kind: 'same' }
  | { kind: 'up' | 'down'; places: number }
  | { kind: 'entered' }
  | { kind: 'left'; from: number }
  | { kind: 'still-absent' }

export interface Track {
  /** The last measure that read something; null when none ever did. */
  latest: Measured | null
  /** What it is compared with. */
  previous: Measured | null
  movement: Movement | null
  /** The last attempt read nothing: `latest` is older than it. */
  stale: boolean
}

/** Closer than this, two measures are of the same week: a gesture by hand must not hide what the week changed. */
const WEEK_APART_DAYS = 5

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/** `history`: the measures of one keyword, in any order. */
export function trackOf(history: readonly Measured[]): Track {
  const byDay = [...history].sort((a, b) => b.measured_on.localeCompare(a.measured_on))
  const read = byDay.filter(({ outcome }) => outcome !== 'unreadable')
  const [latest = null, ...earlier] = read
  if (!latest) return { latest: null, previous: null, movement: null, stale: byDay.length > 0 }
  const previous = earlier.find(({ measured_on: day }) => daysBetween(day, latest.measured_on) >= WEEK_APART_DAYS) ?? earlier[0] ?? null
  return { latest, previous, movement: movementOf(latest, previous), stale: byDay[0] !== latest }
}

function movementOf({ rank }: Measured, previous: Measured | null): Movement {
  if (!previous) return { kind: 'first' }
  if (rank === null) return previous.rank === null ? { kind: 'still-absent' } : { kind: 'left', from: previous.rank }
  if (previous.rank === null) return { kind: 'entered' }
  const places = previous.rank - rank
  return places === 0 ? { kind: 'same' } : { kind: places > 0 ? 'up' : 'down', places: Math.abs(places) }
}

// ─── What is worth telling ───────────────────────────────────────────────────

export interface Setback {
  from: number
  /** Null: no longer among the results. */
  to: number | null
}

/** Those a client sees without scrolling. */
const FIRST_PLACES = 3
const NOTABLE_LOSS = 5
/** Older, the measure says nothing of this week: the next one is late. */
const FRESH_DAYS = 7

/** A week does not make a trend: only a way out of the first three, or five places lost, is told outside the table (R7). */
export function setbackOf({ latest, previous }: Track, now: Date): Setback | null {
  if (!latest || !previous?.rank || daysBetween(latest.measured_on, parisTime(now).day) > FRESH_DAYS) return null
  const [from, to] = [previous.rank, latest.rank]
  const lost = (to ?? latest.results_read + 1) - from
  const outOfFirst = from <= FIRST_PLACES && (to === null || to > FIRST_PLACES)
  return outOfFirst || lost >= NOTABLE_LOSS ? { from, to } : null
}
