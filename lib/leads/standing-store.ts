// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the prospects' places on Google Maps, in base (migration 050)
// docs/cadrage-leads.md § P9 (P9a)
// ─────────────────────────────────────────────────────────────────────────────
//
// One row per prospect. A row read back is data, not a promise: checked before
// anything renders it.

import { z } from 'zod'
import { createServiceClient } from '@/lib/supabase'
import { normalizeKeyword } from '@/src/core/domain/keywords/planner'
import type { Business, Standing, StandingOutcome } from '@/src/core/domain/leads/standing'

/**
 * Besides what Maps says: `online`, `agency`, `no_trade`, `no_town` — there is
 * no search to make ; `unreadable`, `challenge` — another day may tell.
 */
export type CheckOutcome = StandingOutcome | 'online' | 'agency' | 'no_trade' | 'no_town' | 'unreadable' | 'challenge'
export const CHECK_OUTCOMES: readonly CheckOutcome[] = ['ranked', 'unranked', 'absent', 'unsure', 'online', 'agency', 'no_trade', 'no_town', 'unreadable', 'challenge']

export interface LeadToPlace {
  leadId: string
  domain: string
  siteUrl: string
  name: string
  attempts: number
}

export interface NewStanding extends Partial<Pick<Business, 'trade' | 'town'>>, Partial<Omit<Standing, 'outcome'>> {
  outcome: CheckOutcome
  query?: string
}

/** What the queue shows of it. */
export interface LeadStanding {
  outcome: CheckOutcome
  trade: string | null
  town: string | null
  query: string | null
  /** The search as the volumes know it (P9d). */
  searchKey: string | null
  rank: number | null
  resultsRead: number
  own: Standing['own']
  competitor: Standing['competitor']
  leaders: Standing['leaders']
  readOn: string
}

interface DueRow {
  lead_id: string
  domain: string
  site_url: string
  name: string
  attempts: number
}

/** The most `lead_standings_due` answers. */
export const STANDING_QUEUE_LIMIT = 100

/** The prospects to look for today, accountants first; none within a week of a check by Google (`lead_standings_due`). */
export async function leadsToPlace(today: string, limit: number): Promise<LeadToPlace[]> {
  const { data, error } = await createServiceClient().rpc('lead_standings_due', { p_today: today, p_limit: limit })
  if (error) throw new Error(`prospects à situer illisibles : ${error.message}`)
  return ((data ?? []) as DueRow[]).map((row) => ({ leadId: row.lead_id, domain: row.domain, siteUrl: row.site_url, name: row.name, attempts: row.attempts }))
}

export async function saveStanding(lead: LeadToPlace, standing: NewStanding, today: string): Promise<void> {
  const { error } = await createServiceClient().from('lead_standings').upsert({
    lead_id: lead.leadId,
    domain: lead.domain,
    outcome: standing.outcome,
    trade: standing.trade ?? null,
    town: standing.town ?? null,
    query: standing.query ?? null,
    search_key: standing.query ? normalizeKeyword(standing.query) : null,
    // Another search, perhaps: its volume is to ask for.
    volume_asked_on: null,
    rank: standing.rank ?? null,
    results_read: standing.resultsRead ?? 0,
    own: standing.own ?? null,
    competitor: standing.competitor ?? null,
    leaders: standing.leaders ?? [],
    attempts: lead.attempts + 1,
    read_on: today,
  }, { onConflict: 'lead_id' })
  if (error) throw new Error(`place non enregistrée : ${error.message}`)
}

// ─── A stored row ────────────────────────────────────────────────────────────

export const STANDING_COLUMNS = 'outcome, trade, town, query, search_key, rank, results_read, own, competitor, leaders, read_on'

const PLACE = z.object({ name: z.string(), rating: z.number().nullable(), reviews: z.number().nullable(), website: z.url({ protocol: /^https?$/ }).nullable() })
const ROW = z.object({
  outcome: z.enum(CHECK_OUTCOMES as [CheckOutcome, ...CheckOutcome[]]),
  trade: z.string().nullable(),
  town: z.string().nullable(),
  query: z.string().nullable(),
  search_key: z.string().nullable(),
  rank: z.number().nullable(),
  results_read: z.number(),
  own: PLACE.nullable(),
  // Null on a place read before P9b.
  leaders: z.array(PLACE.extend({ rank: z.number() })).nullable(),
  competitor: PLACE.extend({ website: z.url({ protocol: /^https?$/ }), rank: z.number() }).nullable(),
  read_on: z.string(),
})

/** Null when there is none, or when it is not one. */
export function readStanding(value: unknown): LeadStanding | null {
  const row = ROW.safeParse(value)
  if (!row.success) return null
  const { results_read: resultsRead, read_on: readOn, search_key: searchKey, leaders, ...rest } = row.data
  return { ...rest, searchKey, leaders: leaders ?? [], resultsRead, readOn }
}

/** The places of these prospects, each for the site it was read for (P9b). */
export async function standingsOf(leads: ReadonlyArray<{ leadId: string; domain: string }>): Promise<Map<string, LeadStanding>> {
  if (leads.length === 0) return new Map()
  const { data, error } = await createServiceClient()
    .from('lead_standings')
    .select(`lead_id, domain, ${STANDING_COLUMNS}`)
    .in('lead_id', leads.map(({ leadId }) => leadId))
  if (error) throw new Error(`places illisibles : ${error.message}`)
  const domains = new Map(leads.map(({ leadId, domain }) => [leadId, domain]))
  const places = new Map<string, LeadStanding>()
  for (const row of data as unknown as Array<{ lead_id: string; domain: string }>) {
    const standing = domains.get(row.lead_id) === row.domain ? readStanding(row) : null
    if (standing) places.set(row.lead_id, standing)
  }
  return places
}
