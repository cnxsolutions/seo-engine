// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — how often the prospects' searches are made (P9d)
// docs/cadrage-leads.md § P9, rule A7
// ─────────────────────────────────────────────────────────────────────────────
//
// Once a day, after the last places are read on Google Maps, the searches whose
// volume is not known go together in ONE search of the Keyword Planner, at the
// end of the campaigns' queue and under its daily cap (lib/keywords/research-queue.ts).
// The answer lands in the campaigns' cache, where the night's audits read it. A
// volume that comes later has its audit built again (`lead_audits_due`, 054).

import { createServiceClient } from '@/lib/supabase'
import { indexerFromEnv } from '@/lib/indexing/requester'
import { countPendingRuns, readKeywordMetrics, supabaseKeywordResearchStore } from '@/lib/keywords/store'
import { prospectionSettings, type ProspectionSettings } from '@/lib/settings/values'
import { MAX_PENDING_RUNS, MAX_PLANNER_SEEDS } from '@/src/core/domain/keywords/planner'
import { parisDay } from '@/src/core/domain/leads/collection-days'
import type { Demand } from '@/src/core/domain/leads/demand'

export interface SearchToMeasure {
  searchKey: string
  query: string
}

export type VolumesOutcome =
  | { status: 'off' }
  | { status: 'done'; asked: number }
  | { status: 'failed'; message: string }

export interface VolumesDeps {
  settings(): Promise<ProspectionSettings>
  /** False without the server's Chrome: nothing would ever empty the queue. */
  hasPlanner(): boolean
  pendingRuns(): Promise<number>
  volumesDue(today: string, limit: number): Promise<SearchToMeasure[]>
  enqueue(queries: string[]): Promise<void>
  markAsked(searchKeys: readonly string[], today: string): Promise<void>
  now(): Date
}

// ─── Storage ─────────────────────────────────────────────────────────────────

/** The searches to measure, accountants first (`lead_volumes_due`, migration 054). */
export async function volumesDue(today: string, limit: number): Promise<SearchToMeasure[]> {
  const { data, error } = await createServiceClient().rpc('lead_volumes_due', { p_today: today, p_limit: limit })
  if (error) throw new Error(`volumes à demander illisibles : ${error.message}`)
  return ((data ?? []) as Array<{ search_key: string; query: string }>).map((row) => ({ searchKey: row.search_key, query: row.query }))
}

export async function markAsked(searchKeys: readonly string[], today: string): Promise<void> {
  const { error } = await createServiceClient().from('lead_standings').update({ volume_asked_on: today }).in('search_key', [...searchKeys])
  if (error) throw new Error(`demande de volume non notée : ${error.message}`)
}

/** What Google said of these searches; one it gave no figure for is not there. */
export async function demandOf(searchKeys: readonly string[]): Promise<Map<string, Demand>> {
  const demands = new Map<string, Demand>()
  for (const { keywordNormalized, volumeLow, volumeHigh, fetchedAt } of await readKeywordMetrics([...new Set(searchKeys)])) {
    if (volumeLow === null || volumeHigh === null) continue
    demands.set(keywordNormalized, { low: volumeLow, high: volumeHigh, readOn: parisDay(new Date(fetchedAt)) })
  }
  return demands
}

// ─── The day's demand ────────────────────────────────────────────────────────

const defaultDeps: VolumesDeps = {
  settings: prospectionSettings,
  hasPlanner: () => indexerFromEnv() !== null,
  pendingRuns: countPendingRuns,
  volumesDue,
  enqueue: async (seeds) => {
    await supabaseKeywordResearchStore.enqueue({ campaignId: null, seeds })
  },
  markAsked,
  now: () => new Date(),
}

export async function askVolumes(deps: VolumesDeps = defaultDeps): Promise<VolumesOutcome> {
  try {
    const settings = await deps.settings()
    if (!settings.enabled || !settings.sireneKey || !deps.hasPlanner()) return { status: 'off' }
    // A queue that no longer moves (Google waits for someone): one more would not help.
    if ((await deps.pendingRuns()) >= MAX_PENDING_RUNS) return { status: 'done', asked: 0 }

    const today = parisDay(deps.now())
    const searches = await deps.volumesDue(today, MAX_PLANNER_SEEDS)
    if (searches.length === 0) return { status: 'done', asked: 0 }
    await deps.enqueue(searches.map(({ query }) => query))
    await deps.markAsked(searches.map(({ searchKey }) => searchKey), today)
    return { status: 'done', asked: searches.length }
  } catch (error) {
    return { status: 'failed', message: error instanceof Error ? error.message : String(error) }
  }
}
