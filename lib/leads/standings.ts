// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — a prospect's place on Google Maps, and who is first (P9a)
// docs/cadrage-leads.md § P9
// ─────────────────────────────────────────────────────────────────────────────
//
// Twice a day (STANDING_PASSES), a few prospects each time, among those whose
// site said a trade and a town (reading.ts): the server's Chrome, signed out,
// searches « plombier Brest » on Google Maps — and the prospect's own name when it
// is not there. Their site is read again for its telephones, which prove a profile
// is theirs.
//
// This Chrome knocks from the same address as the indexing requests and the
// clients' profiles: few searches, spaced out, and none for a week once Google
// asks whether it is a robot. Nothing here writes to a prospect, nor prepares an
// e-mail. A log holds figures, never a name (R14).

import { placeFinderFromEnv, type PlaceFinder } from '@/lib/gbp/browser'
import { supabaseIndexRequestStore, type IndexRequestStore } from '@/lib/indexing/request-store'
import { prospectionSettings, type ProspectionSettings } from '@/lib/settings/values'
import { readSiteWords, type SiteWords } from '@/src/adapters/leads/site-reader'
import { parisDay } from '@/src/core/domain/leads/collection-days'
import { isListed, nameQuery, PLACED_PER_PASS, standingOf, tradeQuery } from '@/src/core/domain/leads/standing'
import { leadsToPlace, saveStanding, type LeadToPlace, type NewStanding } from './standing-store'

/** Taken from the queue per pass: a site that no longer answers costs no Chrome. */
export const READ_PER_PASS = 20
const PAUSE_BETWEEN_SEARCHES_MS = 10_000

export type StandingsOutcome =
  | { status: 'off'; reason: 'disabled' | 'no_browser' }
  /** `stopped`: Google waits for someone on the server, or has just asked who we are. */
  | { status: 'done' | 'busy' | 'stopped'; read: number; placed: number }
  | { status: 'failed'; read: number; placed: number; message: string }

export interface StandingsDeps {
  settings(): Promise<ProspectionSettings>
  /** `null` when the server's Chrome is not set up. */
  finder: PlaceFinder | null
  session: Pick<IndexRequestStore, 'session'>
  leadsToPlace(today: string, limit: number): Promise<LeadToPlace[]>
  readSiteWords(siteUrl: string): Promise<SiteWords | null>
  saveStanding(lead: LeadToPlace, standing: NewStanding, today: string): Promise<void>
  now(): Date
  pause(ms: number): Promise<void>
}

const defaultDeps = (): StandingsDeps => ({
  settings: prospectionSettings,
  finder: placeFinderFromEnv(),
  session: supabaseIndexRequestStore,
  leadsToPlace,
  readSiteWords: (siteUrl) => readSiteWords(siteUrl),
  saveStanding,
  now: () => new Date(),
  pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
})

export async function placeProspects(deps: StandingsDeps = defaultDeps()): Promise<StandingsOutcome> {
  const { finder } = deps
  const settings = await deps.settings()
  if (!settings.enabled || !settings.sireneKey) return { status: 'off', reason: 'disabled' }
  if (!finder) return { status: 'off', reason: 'no_browser' }

  let read = 0
  let placed = 0
  try {
    if ((await deps.session.session()).status !== 'ok') return { status: 'stopped', read, placed }
    const today = parisDay(deps.now())
    for (const lead of await deps.leadsToPlace(today, READ_PER_PASS)) {
      if (placed >= PLACED_PER_PASS) break
      const site = await deps.readSiteWords(lead.siteUrl)
      read += 1
      if (!site) {
        await deps.saveStanding(lead, { ...sortedAs(lead), outcome: 'unreadable' }, today)
        continue
      }
      if (placed > 0) await deps.pause(PAUSE_BETWEEN_SEARCHES_MS)
      const standing = await searchFor(lead, site, finder, deps)
      // Chrome was taken all along: nothing was learnt of this one, the next pass has it.
      if (standing === 'busy') return { status: 'busy', read, placed }
      placed += 1
      await deps.saveStanding(lead, standing, today)
      if (standing.outcome === 'challenge') return { status: 'stopped', read, placed }
    }
    return { status: 'done', read, placed }
  } catch (error) {
    return { status: 'failed', read, placed, message: error instanceof Error ? error.message : String(error) }
  }
}

/** What its site said when it was sorted: kept, so that another day may search again. */
const sortedAs = ({ trade, town }: LeadToPlace) => ({ audience: 'local', trade, town }) as const

async function searchFor(lead: LeadToPlace, site: SiteWords, finder: PlaceFinder, deps: StandingsDeps): Promise<NewStanding | 'busy'> {
  const query = tradeQuery(lead.trade, lead.town)
  const about = { ...sortedAs(lead), query }
  const identity = { name: lead.name, hosts: [...new Set([lead.domain, ...site.hosts])], phones: site.phones }

  const list = await finder.search(query)
  if (list.outcome === 'busy') return 'busy'
  if (list.outcome !== 'ok') return { ...about, outcome: list.outcome === 'challenge' ? 'challenge' : 'unreadable' }

  const own = isListed(list.places, identity) ? null : nameQuery(lead.name, lead.town)
  if (own === null) return { ...about, ...standingOf(list.places, null, identity) }
  await deps.pause(PAUSE_BETWEEN_SEARCHES_MS)
  const byName = await finder.search(own)
  if (byName.outcome === 'busy') return 'busy'
  if (byName.outcome !== 'ok') return { ...about, outcome: byName.outcome === 'challenge' ? 'challenge' : 'unreadable' }
  return { ...about, ...standingOf(list.places, byName.places, identity) }
}
