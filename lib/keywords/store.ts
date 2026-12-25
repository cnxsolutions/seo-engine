// ─────────────────────────────────────────────────────────────────────────────
// What the keyword research queue reads and writes (migration 041)
// SEO Engine - Supabase adapter of lib/keywords/research-queue.ts.
// ─────────────────────────────────────────────────────────────────────────────
//
// Like lib/indexing/request-store.ts, every read a decision depends on THROWS:
// « the queue could not be read » must never turn into « nothing to do », and
// even less into « the daily cap is not reached ».

import { createServiceClient } from '@/lib/supabase'
import {
  PLANNER_LANGUAGE,
  PLANNER_ZONE,
  normalizeKeyword,
  type KeywordMetrics,
  type PlannerOutcome,
} from '@/src/core/domain/keywords/planner'

export type KeywordRunStatus = 'pending' | 'running' | 'done' | 'failed'

export interface KeywordRun {
  id: string
  campaign_id: string | null
  seeds: string[]
  status: KeywordRunStatus
  outcome: PlannerOutcome | null
  detail: string | null
  mode: 'ranges' | 'exact' | null
  ideas_count: number | null
  keywords: string[]
  requested_at: string
  started_at: string | null
  finished_at: string | null
}

export interface RunResult {
  status: Extract<KeywordRunStatus, 'done' | 'failed'>
  outcome: PlannerOutcome
  detail: string | null
  mode: 'ranges' | 'exact' | null
  /** Normalised keywords, Google's order: the seeds first. */
  keywords: string[]
}

/** A cached volume, as the screens read it. */
export interface StoredMetrics extends KeywordMetrics {
  keywordNormalized: string
  fetchedAt: string
}

/** The port the queue depends on; the Supabase implementation is below. */
export interface KeywordResearchStore {
  enqueue(input: { campaignId: string | null; seeds: string[] }): Promise<KeywordRun>
  /** Start times of the runs started since `since`: the daily cap counts them. */
  startedSince(since: Date): Promise<string[]>
  /** Runs still « running » that started before `before`, cut by a restart: asked again once, then closed as failed. */
  closeStaleRuns(before: Date, now: Date): Promise<number>
  /** The oldest pending run, now running; null when none is waiting. Its `outcome` is the one of its first try, if any. */
  claimNext(now: Date): Promise<KeywordRun | null>
  /** Back in the queue at its place, after a first try without an answer. */
  askAgain(id: string, detail: string | null): Promise<void>
  finishRun(id: string, result: RunResult, now: Date): Promise<void>
  saveMetrics(ideas: readonly KeywordMetrics[], now: Date): Promise<void>
}

const RUN_COLUMNS =
  'id, campaign_id, seeds, status, outcome, detail, mode, ideas_count, keywords, requested_at, started_at, finished_at'

/** Rows per upsert: a broad seed returns about 1 600 ideas. */
const UPSERT_CHUNK = 500

export const STALE_RUN_DETAIL = 'Interrompue (redémarrage de Chrome ou du moteur).'

/**
 * A run waiting for its second and last try: pending, with the outcome of the
 * first one. `requested_at` does not move, so it keeps its place.
 */
const SECOND_TRY = { status: 'pending', outcome: 'failed' } as const

function fail(what: string, message: string): never {
  throw new Error(`keyword_research : ${what} (${message})`)
}

/** One row per keyword: Postgres refuses an upsert that touches the same row twice. */
export function metricsRows(ideas: readonly KeywordMetrics[], now: Date): Array<Record<string, unknown>> {
  const seen = new Set<string>()
  const rows: Array<Record<string, unknown>> = []
  for (const idea of ideas) {
    const normalized = normalizeKeyword(idea.keyword)
    if (!normalized || seen.has(normalized)) continue
    seen.add(normalized)
    rows.push({
      keyword_normalized: normalized,
      keyword: idea.keyword,
      zone: PLANNER_ZONE,
      language: PLANNER_LANGUAGE,
      volume_low: idea.volumeLow,
      volume_high: idea.volumeHigh,
      trend_3m: idea.trend3m,
      trend_yoy: idea.trendYoy,
      competition: idea.competition,
      competition_index: idea.competitionIndex,
      bid_low: idea.bidLow,
      bid_high: idea.bidHigh,
      fetched_at: now.toISOString(),
    })
  }
  return rows
}

export const supabaseKeywordResearchStore: KeywordResearchStore = {
  async enqueue({ campaignId, seeds }) {
    const { data, error } = await createServiceClient()
      .from('keyword_research_runs')
      .insert({ campaign_id: campaignId, seeds, zone: PLANNER_ZONE, language: PLANNER_LANGUAGE })
      .select(RUN_COLUMNS)
      .single()
    if (error) fail('mise en file refusée', error.message)
    return data as KeywordRun
  },

  async startedSince(since) {
    const { data, error } = await createServiceClient()
      .from('keyword_research_runs')
      .select('started_at')
      .gte('started_at', since.toISOString())
      .limit(500)
    if (error) fail('file illisible', error.message)
    return (data ?? []).map((row) => (row as { started_at: string }).started_at)
  },

  async closeStaleRuns(before, now) {
    const stale = (update: Record<string, string>) =>
      createServiceClient()
        .from('keyword_research_runs')
        .update({ ...update, detail: STALE_RUN_DETAIL })
        .eq('status', 'running')
        .lt('started_at', before.toISOString())
    const closed = await stale({ status: 'failed', finished_at: now.toISOString() }).eq('outcome', 'failed').select('id')
    if (closed.error) fail('fermeture des recherches interrompues refusée', closed.error.message)
    const again = await stale(SECOND_TRY).is('outcome', null).select('id')
    if (again.error) fail('remise en file des recherches interrompues refusée', again.error.message)
    return closed.data.length + again.data.length
  },

  async claimNext(now) {
    const supabase = createServiceClient()
    const { data: next, error } = await supabase
      .from('keyword_research_runs')
      .select('id')
      .eq('status', 'pending')
      .order('requested_at', { ascending: true })
      .limit(1)
      .maybeSingle()
    if (error) fail('file illisible', error.message)
    if (!next) return null

    // Compare-and-swap: a run claimed meanwhile is not claimed twice.
    const { data, error: claimError } = await supabase
      .from('keyword_research_runs')
      .update({ status: 'running', started_at: now.toISOString() })
      .eq('id', (next as { id: string }).id)
      .eq('status', 'pending')
      .select(RUN_COLUMNS)
      .maybeSingle()
    if (claimError) fail('réclamation refusée', claimError.message)
    return (data as KeywordRun | null) ?? null
  },

  async askAgain(id, detail) {
    const { error } = await createServiceClient().from('keyword_research_runs').update({ ...SECOND_TRY, detail }).eq('id', id)
    if (error) fail('remise en file refusée', error.message)
  },

  async finishRun(id, result, now) {
    const { error } = await createServiceClient()
      .from('keyword_research_runs')
      .update({
        status: result.status,
        outcome: result.outcome,
        detail: result.detail,
        mode: result.mode,
        ideas_count: result.keywords.length,
        keywords: result.keywords,
        finished_at: now.toISOString(),
      })
      .eq('id', id)
    if (error) fail('écriture du résultat refusée', error.message)
  },

  async saveMetrics(ideas, now) {
    const rows = metricsRows(ideas, now)
    const supabase = createServiceClient()
    for (let index = 0; index < rows.length; index += UPSERT_CHUNK) {
      const { error } = await supabase
        .from('keyword_metrics')
        .upsert(rows.slice(index, index + UPSERT_CHUNK), { onConflict: 'keyword_normalized,zone,language' })
      if (error) fail('écriture des volumes refusée', error.message)
    }
  },
}

/** Searches still waiting: the route refuses a new one past MAX_PENDING_RUNS. */
export async function countPendingRuns(): Promise<number> {
  const { count, error } = await createServiceClient()
    .from('keyword_research_runs')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending')
  if (error) fail('file illisible', error.message)
  return count ?? 0
}

/** The searches waiting, in the order the passes take them. */
export async function pendingRunIds(): Promise<string[]> {
  const { data, error } = await createServiceClient()
    .from('keyword_research_runs')
    .select('id')
    .eq('status', 'pending')
    .order('requested_at', { ascending: true })
    .limit(200)
  if (error) fail('file illisible', error.message)
  return (data ?? []).map((row) => (row as { id: string }).id)
}

export async function campaignExists(id: string): Promise<boolean> {
  const { data, error } = await createServiceClient().from('campaigns').select('id').eq('id', id).maybeSingle()
  if (error) fail('campagne illisible', error.message)
  return data !== null
}

/** The latest runs, newest first: what the operator reads. */
export async function listKeywordRuns(limit: number): Promise<KeywordRun[]> {
  const { data, error } = await createServiceClient()
    .from('keyword_research_runs')
    .select(RUN_COLUMNS)
    .order('requested_at', { ascending: false })
    .limit(limit)
  if (error) fail('file illisible', error.message)
  return (data ?? []) as KeywordRun[]
}

export async function getKeywordRun(id: string): Promise<KeywordRun | null> {
  const { data, error } = await createServiceClient()
    .from('keyword_research_runs')
    .select(RUN_COLUMNS)
    .eq('id', id)
    .maybeSingle()
  if (error) fail('recherche illisible', error.message)
  return (data as KeywordRun | null) ?? null
}

/** Keywords per read: the list travels in the URL, which PostgREST caps. */
const READ_CHUNK = 150

/** The cached volumes of these keywords (normalised), in no particular order. */
export async function readKeywordMetrics(normalized: readonly string[]): Promise<StoredMetrics[]> {
  const supabase = createServiceClient()
  const rows: Array<Record<string, string | number | null>> = []
  for (let index = 0; index < normalized.length; index += READ_CHUNK) {
    const { data, error } = await supabase
      .from('keyword_metrics')
      .select('keyword_normalized, keyword, volume_low, volume_high, trend_3m, trend_yoy, competition, competition_index, bid_low, bid_high, fetched_at')
      .eq('zone', PLANNER_ZONE)
      .eq('language', PLANNER_LANGUAGE)
      .in('keyword_normalized', normalized.slice(index, index + READ_CHUNK))
    if (error) fail('volumes illisibles', error.message)
    rows.push(...((data ?? []) as Array<Record<string, string | number | null>>))
  }
  return rows.map((r) => {
    const num = (value: string | number | null) => (value === null ? null : Number(value))
    return {
      keywordNormalized: String(r.keyword_normalized),
      keyword: String(r.keyword),
      volumeLow: num(r.volume_low),
      volumeHigh: num(r.volume_high),
      trend3m: num(r.trend_3m),
      trendYoy: num(r.trend_yoy),
      competition: (r.competition as StoredMetrics['competition']) ?? null,
      competitionIndex: num(r.competition_index),
      bidLow: num(r.bid_low),
      bidHigh: num(r.bid_high),
      fetchedAt: String(r.fetched_at),
    }
  })
}
