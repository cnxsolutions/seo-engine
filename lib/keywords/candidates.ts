// ─────────────────────────────────────────────────────────────────────────────
// Every keyword a campaign's research can work from, once each (M4, MOT-1, MOT-3)
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────

import { brandForms, isBrandQuery, queryTokens } from '@/lib/google/query-match'
import { DEFAULT_PLANNING_WINDOW_DAYS, type QueryPageStat } from '@/lib/google/performance'
import type { KeywordMetrics } from '@/src/core/domain/keywords/planner'
import { normalizeKeyword } from '@/src/core/domain/keywords/planner'
import type { Candidate } from '@/src/core/domain/keywords/selection'
import type { KeywordOrigin, ResearchSeed } from '@/src/core/domain/keywords/seeds'

/** Below this over 90 days, Search Console shows an accident, not a demand. */
const MIN_QUERY_IMPRESSIONS = 10

/** The most shown queries say what the site is seen for; the hundredth says nothing more. */
const MAX_QUERIES = 80

/** Past eight words, a query is a sentence pasted into the search box. */
const MAX_QUERY_WORDS = 8

/** « laminutechantier.fr artisan chantiers »: someone looking for one site, not for a trade. */
const NAMES_A_SITE = /\.(?:fr|com|net|org|eu|io|be|ch)\b/

/** A Search Console query about the trade, with its appearances per month. */
export interface SiteQuery {
  query: string
  monthlyImpressions: number
}

/**
 * The words that make a query this campaign's business: `words` in the form of
 * queryTokens, as businessWordsOf gives them.
 */
export function tradeTest(words: ReadonlySet<string>): (text: string) => boolean {
  return (text) => queryTokens(text).some((token) => words.has(token))
}

/**
 * The site's real queries about the trade, most shown first — the brand's own
 * name left out: someone who types it has found the business already.
 *
 * Appearances are those of the page shown most: two pages of the site in one
 * results page are one search, not two.
 */
export function siteQueries(
  stats: readonly QueryPageStat[],
  site: { name?: string | null; url?: string | null },
  aboutTrade: (text: string) => boolean
): SiteQuery[] {
  const brands = brandForms(site)
  const shown = new Map<string, number>()
  for (const stat of stats) shown.set(stat.query, Math.max(shown.get(stat.query) ?? 0, stat.impressions))
  return [...shown]
    .filter(([query, impressions]) =>
      impressions >= MIN_QUERY_IMPRESSIONS &&
      query.split(' ').length <= MAX_QUERY_WORDS &&
      !NAMES_A_SITE.test(query) &&
      !isBrandQuery(query, brands) &&
      aboutTrade(query))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_QUERIES)
    .map(([query, impressions]) => ({ query, monthlyImpressions: Math.round((impressions * 30) / DEFAULT_PLANNING_WINDOW_DAYS) }))
}

export interface CandidateInput {
  seeds: readonly ResearchSeed[]
  queries: readonly SiteQuery[]
  suggestions: readonly string[]
  /** Normalised keywords the searches of the tool brought back. */
  ideas: readonly string[]
  /** By normalised keyword. */
  metrics: ReadonlyMap<string, KeywordMetrics>
}

/** Once each, under its most telling origin: a seed stays a seed when Google brings it back. */
export function collectCandidates(input: CandidateInput): Candidate[] {
  const impressions = new Map(input.queries.map(({ query, monthlyImpressions }) => [normalizeKeyword(query), monthlyImpressions]))
  const candidates = new Map<string, Candidate>()
  const add = (keyword: string, origin: KeywordOrigin) => {
    const normalized = normalizeKeyword(keyword)
    if (!normalized || candidates.has(normalized)) return
    const metrics = input.metrics.get(normalized) ?? null
    candidates.set(normalized, {
      keyword: origin === 'google_ads' ? (metrics?.keyword ?? keyword) : keyword.trim(),
      normalized,
      origin,
      metrics,
      monthlyImpressions: impressions.get(normalized) ?? null,
    })
  }
  for (const seed of input.seeds) add(seed.keyword, seed.origin)
  for (const { query } of input.queries) add(query, 'search_console')
  for (const suggestion of input.suggestions) add(suggestion, 'suggestion')
  for (const idea of input.ideas) add(idea, 'google_ads')
  return [...candidates.values()]
}
