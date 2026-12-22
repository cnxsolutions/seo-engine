// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — tracking, automatic segments, purge
// docs/cadrage-leads.md SUIV-1 to SUIV-3, RGPD-3, R5, R11 (P6)
// ─────────────────────────────────────────────────────────────────────────────
//
// What happened to the companies collected, per segment, and when a segment
// may send without the operator. The groupings themselves (activity by NAF
// division, region by département) are written once, in SQL (migration 039),
// where the figures are counted; the keys below are the ones it returns.
//
// A segment goes automatic only on figures that prove it: enough e-mails sent
// over the last 90 days, not one complaint, bounces under R10's 3 %. It falls
// back to the operator on its first complaint, or when its bounces pass 3 % —
// stricter than the global pause of R10 (0.1 % of all sends), on purpose: one
// segment that annoys must not wait for the others to dilute it.
//
// Pure: dates in, dates out.

import { BOUNCE_RATE_LIMIT } from './sending'

/** SUIV-1, from the most advanced: a company is counted once, at its furthest status. */
export const PROSPECT_STATUSES = [
  'spotted',
  'qualified',
  'ready',
  'sent',
  'viewed',
  'replied',
  'client',
  'declined',
  'opposed',
] as const
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number]

/** `lead_activity_group` (039): NAF divisions, the same trades in NAF rev. 2 and NAF 2025. */
export const ACTIVITY_GROUPS = [
  'btp',
  'commerce',
  'conseil',
  'services_personne',
  'services_entreprises',
  'hotellerie',
  'sante',
  'information',
  'immobilier',
  'transport',
  'industrie',
  'loisirs',
  'enseignement',
  'finance',
  'agriculture',
  'autre',
] as const
export type ActivityGroup = (typeof ACTIVITY_GROUPS)[number]

/** `lead_region` (039): the Insee code of the region, 'autre' for an overseas collectivity. */
export const REGIONS = [
  '11', '24', '27', '28', '32', '44', '52', '53', '75', '76', '84', '93', '94',
  '01', '02', '03', '04', '06', 'autre',
] as const
export type Region = (typeof REGIONS)[number]

/** How the company's site was found: the AFNIC day list, its name, or no site. */
export const SOURCES = ['afnic', 'nom', 'aucun'] as const
export type Source = (typeof SOURCES)[number]

export type Dimension = 'activity' | 'region' | 'source'
export const DIMENSIONS: readonly Dimension[] = ['activity', 'region', 'source']

export interface SegmentFigures {
  companies: number
  withEmail: number
  sent: number
  viewed: number
  replied: number
  clients: number
  complaints: number
  bounced: number
}

/** The tracking reads the companies collected over one of these periods, in days. */
export const TRACKING_PERIODS = [30, 90, 365] as const
export type TrackingPeriod = (typeof TRACKING_PERIODS)[number]
export const DEFAULT_TRACKING_PERIOD: TrackingPeriod = 90

/** SUIV-3: a segment's figures are read over the companies of the last 90 days. */
export const SEGMENT_WINDOW_DAYS = 90
/** SUIV-3: below this many e-mails sent, a segment's rates prove nothing. */
export const AUTO_MIN_SENT = 20

/** `part` out of `whole`, between 0 and 1; null when there is nothing to divide. */
export function rate(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null
}

export type SegmentTrouble = 'complaints' | 'bounces'

/** Why a segment must go back to the operator, or null. */
export function segmentTrouble(figures: Pick<SegmentFigures, 'sent' | 'complaints' | 'bounced'>): SegmentTrouble | null {
  if (figures.complaints > 0) return 'complaints'
  if (figures.sent > 0 && figures.bounced / figures.sent > BOUNCE_RATE_LIMIT) return 'bounces'
  return null
}

/** SUIV-3: may this segment send without the operator? */
export function canGoAutomatic(figures: Pick<SegmentFigures, 'sent' | 'complaints' | 'bounced'>): boolean {
  return figures.sent >= AUTO_MIN_SENT && segmentTrouble(figures) === null
}

/** The first instant of a window of `days` days ending `now`. */
export function windowStart(now: Date, days: number): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString()
}

/** R11: three years after the last contact, a prospect is erased. */
export const PURGE_AFTER_YEARS = 3
/** At most this many companies a night: the purge never holds the base for long. */
export const PURGE_BATCH = 5000

/** Everything older than this instant, without a contact since, is erased. */
export function purgeBefore(now: Date): string {
  const before = new Date(now.getTime())
  before.setUTCFullYear(before.getUTCFullYear() - PURGE_AFTER_YEARS)
  return before.toISOString()
}

/** `?periode=` → one of the periods; anything else → the default. */
export function readPeriod(value: string | undefined): TrackingPeriod {
  const days = Number(value)
  return (TRACKING_PERIODS as readonly number[]).includes(days) ? (days as TrackingPeriod) : DEFAULT_TRACKING_PERIOD
}

export function isActivityGroup(value: string): value is ActivityGroup {
  return (ACTIVITY_GROUPS as readonly string[]).includes(value)
}

export function isRegion(value: string): value is Region {
  return (REGIONS as readonly string[]).includes(value)
}
