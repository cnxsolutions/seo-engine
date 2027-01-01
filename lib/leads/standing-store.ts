// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what each prospect sells, and its place on Google, in base
// docs/cadrage-leads.md § P9 (P9a, migration 050), § P9f (F1, migration 056)
// ─────────────────────────────────────────────────────────────────────────────
//
// One row per prospect, which goes through three queues at most: its site is read
// (`read`), then a business of a town is looked for on Google Maps (`maps`), an
// online shop on Google (`google`). A row read back is data, not a promise:
// checked before anything renders it.

import { z } from 'zod'
import { createServiceClient } from '@/lib/supabase'
import { normalizeKeyword } from '@/src/core/domain/keywords/planner'
import { HOLDER_KINDS, type HolderKind, type PageHolder } from '@/src/core/domain/leads/shop'
import { AUDIENCES, type Audience, type Business, type Standing, type StandingOutcome } from '@/src/core/domain/leads/standing'

/**
 * Besides what Maps says: `waiting` — sorted, its place is still to look for;
 * `listed`, `unlisted` — a shop on Google's first page, or not; `online`,
 * `agency`, `no_trade`, `no_town`, and for a shop `preorder`, `foreign`,
 * `wholesale`, `no_product`, `no_demand` — there is no search to make;
 * `unreadable`, `challenge` — another day may tell.
 */
const OUTCOMES = [
  'waiting',
  'ranked', 'unranked', 'absent', 'unsure', 'online', 'agency', 'no_trade', 'no_town', 'unreadable', 'challenge',
  'listed', 'unlisted', 'preorder', 'foreign', 'wholesale', 'no_product', 'no_demand',
] as const
export type CheckOutcome = StandingOutcome | Exclude<(typeof OUTCOMES)[number], StandingOutcome>

export interface QueuedLead {
  leadId: string
  domain: string
  siteUrl: string
  name: string
  attempts: number
}

export interface LeadToPlace extends QueuedLead {
  trade: string
  town: string
}

export interface ShopToSearch extends QueuedLead {
  products: string[]
}

/** The first page of Google for what a shop sells (P9f). */
export interface ShopPage {
  /** Google shows pages of its site; null when that could not be asked. */
  known: boolean | null
  /** The others on the page, in order. */
  holders: PageHolder[]
  rival: PageHolder | null
  /** Google's AI answer: none; not readable without another search; links to the rival, or does not. */
  ai: 'none' | 'unread' | 'cites' | 'silent'
}

export interface NewStanding extends Partial<Pick<Business, 'trade' | 'town'>>, Partial<Omit<Standing, 'outcome'>> {
  outcome: CheckOutcome
  /** Absent: the site could not be read. */
  audience?: Audience
  products?: string[]
  google?: ShopPage
  query?: string
}

/** What the screens show of it. */
export interface LeadStanding {
  outcome: CheckOutcome
  /** Null on a site read before the shops were told apart (P9f). */
  audience: Audience | null
  trade: string | null
  town: string | null
  products: string[]
  query: string | null
  /** The search as the volumes know it (P9d). */
  searchKey: string | null
  rank: number | null
  resultsRead: number
  own: Standing['own']
  competitor: Standing['competitor']
  leaders: Standing['leaders']
  google: ShopPage | null
  readOn: string
}

interface QueueRow {
  lead_id: string
  domain: string
  site_url: string
  name: string
  attempts: number
  trade: string | null
  town: string | null
  products: string[] | null
}

/** The prospects a screen counts in the queue for Maps. */
export const STANDING_QUEUE_LIMIT = 100

/** One of the three queues, in its order (`lead_standings_queue`). */
async function queueOf(step: 'read' | 'maps' | 'google', today: string, limit: number): Promise<Array<QueuedLead & Pick<QueueRow, 'trade' | 'town' | 'products'>>> {
  const { data, error } = await createServiceClient().rpc('lead_standings_queue', { p_step: step, p_today: today, p_limit: limit })
  if (error) throw new Error(`prospects à situer illisibles : ${error.message}`)
  return ((data ?? []) as QueueRow[]).map(({ lead_id: leadId, site_url: siteUrl, ...row }) => ({ ...row, leadId, siteUrl }))
}

/** The prospects whose site has not said yet what they sell. */
export async function leadsToRead(today: string, limit: number): Promise<QueuedLead[]> {
  return (await queueOf('read', today, limit)).map(({ leadId, domain, siteUrl, name, attempts }) => ({ leadId, domain, siteUrl, name, attempts }))
}

/** The businesses of a town to look for on Maps, accountants first; none within a week of a check by Google. */
export async function leadsToPlace(today: string, limit: number): Promise<LeadToPlace[]> {
  return (await queueOf('maps', today, limit)).flatMap(({ leadId, domain, siteUrl, name, attempts, trade, town }) =>
    trade && town ? [{ leadId, domain, siteUrl, name, attempts, trade, town }] : [])
}

/** The shops to look for on Google, the one whose contact window closes first ahead. */
export async function shopsToSearch(today: string, limit: number): Promise<ShopToSearch[]> {
  return (await queueOf('google', today, limit)).map(({ leadId, domain, siteUrl, name, attempts, products }) => ({ leadId, domain, siteUrl, name, attempts, products: products ?? [] }))
}

export async function saveStanding(lead: QueuedLead, standing: NewStanding, today: string): Promise<void> {
  const { error } = await createServiceClient().from('lead_standings').upsert({
    lead_id: lead.leadId,
    domain: lead.domain,
    outcome: standing.outcome,
    audience: standing.audience ?? null,
    trade: standing.trade ?? null,
    town: standing.town ?? null,
    products: standing.products ?? null,
    query: standing.query ?? null,
    search_key: standing.query ? normalizeKeyword(standing.query) : null,
    // Another search, perhaps: its volume is to ask for.
    volume_asked_on: null,
    rank: standing.rank ?? null,
    results_read: standing.resultsRead ?? 0,
    own: standing.own ?? null,
    competitor: standing.competitor ?? null,
    leaders: standing.leaders ?? [],
    google: standing.google ?? null,
    // Its site is read: the search that follows has its own three tries.
    attempts: standing.outcome === 'waiting' ? 0 : lead.attempts + 1,
    read_on: today,
  }, { onConflict: 'lead_id' })
  if (error) throw new Error(`place non enregistrée : ${error.message}`)
}

// ─── A stored row ────────────────────────────────────────────────────────────

export const STANDING_COLUMNS = 'outcome, audience, trade, town, products, query, search_key, rank, results_read, own, competitor, leaders, google, read_on'

const WEB_ADDRESS = z.url({ protocol: /^https?$/ })
const PLACE = z.object({ name: z.string(), rating: z.number().nullable(), reviews: z.number().nullable(), website: WEB_ADDRESS.nullable() })
const HOLDER = z.object({ rank: z.number(), host: z.string(), url: WEB_ADDRESS, kind: z.enum(HOLDER_KINDS as [HolderKind, ...HolderKind[]]).nullable() })
const SHOP_PAGE = z.object({ known: z.boolean().nullable(), holders: z.array(HOLDER), rival: HOLDER.nullable(), ai: z.enum(['none', 'unread', 'cites', 'silent']) })
const ROW = z.object({
  outcome: z.enum(OUTCOMES),
  audience: z.enum(AUDIENCES as [Audience, ...Audience[]]).nullable(),
  trade: z.string().nullable(),
  town: z.string().nullable(),
  products: z.array(z.string()).nullable(),
  query: z.string().nullable(),
  search_key: z.string().nullable(),
  rank: z.number().nullable(),
  results_read: z.number(),
  own: PLACE.nullable(),
  // Null on a place read before P9b.
  leaders: z.array(PLACE.extend({ rank: z.number() })).nullable(),
  competitor: PLACE.extend({ website: WEB_ADDRESS, rank: z.number() }).nullable(),
  google: SHOP_PAGE.nullable(),
  read_on: z.string(),
})

/** Null when there is none, or when it is not one. */
export function readStanding(value: unknown): LeadStanding | null {
  const row = ROW.safeParse(value)
  if (!row.success) return null
  const { results_read: resultsRead, read_on: readOn, search_key: searchKey, leaders, products, ...rest } = row.data
  return { ...rest, searchKey, products: products ?? [], leaders: leaders ?? [], resultsRead, readOn }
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
