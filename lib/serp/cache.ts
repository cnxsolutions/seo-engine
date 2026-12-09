// ─────────────────────────────────────────────────────────────────────────────
// SERP cache
// SEO Engine - One fetch per query per freshness window.
// ─────────────────────────────────────────────────────────────────────────────

import { createServiceClient } from '@/lib/supabase'
import { fetchSerp, SerpUnavailableError, type FetchSerpOptions } from './fetch'
import type { SearchEngine } from '@/src/core/domain/serp/research'
import type { SerpParseResult, SerpSnapshot } from './types'

/**
 * How long a snapshot is considered to still describe the SERP.
 *
 * Rankings drift over weeks, not hours, and the numbers this feeds — expected
 * length, common sections, questions asked — are structural rather than
 * positional. Seven days keeps briefs current while collapsing the many
 * re-plans of a single cycle into one round of fetches.
 */
export const SERP_FRESHNESS_DAYS = 7

/** Snapshots older than this are pruned: they no longer describe anything. */
export const SERP_RETENTION_DAYS = 90

/**
 * Casing and spacing variants of the same query must share one entry, otherwise
 * "Plombier Troyes" and "plombier  troyes" are two fetches for one answer.
 */
export function normalizeQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, ' ')
}

export interface GetSerpOptions extends FetchSerpOptions {
  locale?: string
  /** Ignore a fresh cache entry and refetch. */
  force?: boolean
  /** Serve a cached entry only; never fetch. Used to plan without any network. */
  cacheOnly?: boolean
}

/**
 * A snapshot for `query` on one engine (Google unless told otherwise), from
 * cache when fresh enough, otherwise fetched. The engine is part of the key
 * since migration 030: Google and Bing answer the same query differently.
 *
 * Returns null rather than throwing when the SERP cannot be read: this is
 * enrichment, and no plan should fail because Google changed a class name. The
 * reason is logged so a broken parser is visible instead of merely quiet.
 */
export async function getSerpSnapshot(
  query: string,
  opts: GetSerpOptions = {}
): Promise<SerpSnapshot | null> {
  return (await readSerpSnapshot(query, opts)).snapshot
}

export interface SerpReading {
  snapshot: SerpSnapshot | null
  /**
   * Why there is no snapshot, in words the screen can show (§ 3.10). Null
   * whenever a snapshot is returned, a stale one included.
   */
  failure: string | null
}

/** `getSerpSnapshot`, with the cause when nothing could be read: the research sheet keeps it. */
export async function readSerpSnapshot(query: string, opts: GetSerpOptions = {}): Promise<SerpReading> {
  const normalized = normalizeQuery(query)
  if (!normalized) return { snapshot: null, failure: 'Requête vide.' }

  const locale = opts.locale ?? 'fr-FR'
  const engine = opts.engine ?? 'google'
  const cached = await readCache(normalized, locale, engine)

  if (cached && !opts.force && isFresh(cached.fetchedAt)) {
    console.log(`[serp]     cache ${engine} (lu le ${cached.fetchedAt.slice(0, 10)}) — aucune requete envoyee`)
    return { snapshot: cached, failure: null }
  }
  if (opts.cacheOnly) {
    return { snapshot: cached, failure: cached ? null : 'Aucune lecture en cache.' }
  }

  console.log(`[serp]     requete ${engine} en cours...`)

  let parsed: SerpParseResult
  try {
    parsed = await fetchSerp(normalized, opts)
  } catch (error) {
    if (error instanceof SerpUnavailableError) {
      // `config` and `empty` are the ones worth shouting about: a missing or
      // refused key, or a response whose shape moved, will not fix itself.
      // Network blips and exhausted quota are transient and only warn.
      const loud = error.kind === 'config' || error.kind === 'empty'
      const level = loud ? console.error : console.warn
      level(`[serp] ${error.kind}: ${error.message}`)
    } else {
      console.warn('[serp] unexpected failure', error)
    }

    // A stale snapshot beats no evidence at all — the structure of a SERP is
    // stable enough that last month's measurements still beat guessing.
    return { snapshot: cached, failure: cached ? null : describeFailure(error) }
  }

  await writeCache(normalized, locale, engine, parsed)
  return {
    snapshot: { ...parsed, query: normalized, engine, fetchedAt: new Date().toISOString(), fromCache: false },
    failure: null,
  }
}

/** The cause of a failed read, said for the owner rather than for the logs. */
export function describeFailure(error: unknown): string {
  if (!(error instanceof SerpUnavailableError)) return 'Lecture impossible (erreur inattendue).'
  switch (error.kind) {
    case 'config':
      return error.message
    case 'quota':
      return 'Quota SerpApi épuisé.'
    case 'network':
      return 'SerpApi injoignable ou trop lent.'
    case 'empty':
      return 'Aucun résultat dans la réponse de SerpApi.'
    case 'status':
      return `SerpApi a refusé la recherche (${error.message.replace(/^SerpApi:\s*/, '')}).`
  }
}

function isFresh(fetchedAt: string): boolean {
  const age = Date.now() - new Date(fetchedAt).getTime()
  return Number.isFinite(age) && age < SERP_FRESHNESS_DAYS * 86400_000
}

// ─── Storage ────────────────────────────────────────────────────────────────────
//
// Every access is best-effort: the cache is an optimisation, and a database
// hiccup must degrade to a live fetch rather than break planning.

async function readCache(query: string, locale: string, engine: SearchEngine): Promise<SerpSnapshot | null> {
  try {
    const supabase = createServiceClient()
    const { data, error } = await supabase
      .from('serp_snapshots')
      .select('payload, fetched_at')
      .eq('query', query)
      .eq('locale', locale)
      .eq('engine', engine)
      .maybeSingle()

    if (error || !data?.payload) return null

    const payload = data.payload as SerpParseResult
    return {
      ...payload,
      organic: payload.organic ?? [],
      peopleAlsoAsk: payload.peopleAlsoAsk ?? [],
      relatedSearches: payload.relatedSearches ?? [],
      blocked: payload.blocked ?? null,
      query,
      engine,
      fetchedAt: data.fetched_at as string,
      fromCache: true,
    }
  } catch {
    return null
  }
}

async function writeCache(query: string, locale: string, engine: SearchEngine, payload: SerpParseResult): Promise<void> {
  try {
    const supabase = createServiceClient()
    // The unique index of migration 030, (query, locale, engine). Naming two
    // columns here, as before 030, matches no constraint and fails every write.
    const { error } = await supabase
      .from('serp_snapshots')
      .upsert(
        { query, locale, engine, payload, fetched_at: new Date().toISOString() },
        { onConflict: 'query,locale,engine' }
      )
    if (error) console.warn(`[serp] cache write failed: ${error.message}`)
  } catch (error) {
    console.warn('[serp] cache write failed', error)
  }
}

/** Drop snapshots too old to describe anything. Safe to call from a cron job. */
export async function pruneSerpSnapshots(): Promise<number> {
  try {
    const cutoff = new Date(Date.now() - SERP_RETENTION_DAYS * 86400_000).toISOString()
    const supabase = createServiceClient()
    const { data, error } = await supabase
      .from('serp_snapshots')
      .delete()
      .lt('fetched_at', cutoff)
      .select('id')

    if (error) return 0
    return data?.length ?? 0
  } catch {
    return 0
  }
}
