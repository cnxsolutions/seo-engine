// ─────────────────────────────────────────────────────────────────────────────
// What a campaign's keyword research starts from (M4, MOT-1)
// docs/cadrage-mots-cles.md § 3 (MOT)
// ─────────────────────────────────────────────────────────────────────────────
//
// Real words only: what the clients asked for, what the campaign was set up
// with, its trade in each of its towns, the services of the validated offer
// sheet, what Search Console already shows the site for. The Keyword Planner
// answers each search with the seeds' own volumes (ADS-2) and the ideas around
// ALL of them (ADS-1): ten seeds of ten kinds bring back almost nothing, so
// each search holds one kind.
//
// What the first real search said (2026-12-23, the roofer): « service + town »
// has no data at Google (« démoussage toiture châlons »: 7 seeds out of 10
// came back empty), « trade + town » has, and brings the neighbouring towns
// with it (« couvreur epernay », 100 – 1 k). Services are asked bare.
//
// A search of the tool is the scarce resource (R9): a seed already asked in the
// last 30 days, by any campaign, is read back from its search, never asked
// again (planRuns).

import { MAX_PLANNER_SEED_LENGTH, MAX_PLANNER_SEEDS, normalizeKeyword } from './planner'
import { readTowns, townsOf } from './towns'

/** Where a keyword of a campaign comes from: the screen says it, the selection trusts it accordingly. */
export type KeywordOrigin = 'request' | 'seed' | 'offer' | 'search_console' | 'suggestion' | 'google_ads'

export interface ResearchSeed {
  keyword: string
  origin: Extract<KeywordOrigin, 'request' | 'seed' | 'offer' | 'search_console'>
}

/** New searches per research, three at most (R9): six campaigns stay within a week at three a day. */
export const MAX_RESEARCH_RUNS = 3

export interface SeedInput {
  requests: readonly string[]
  campaignKeywords: readonly string[]
  /** What the business calls itself: « Consultant SEO ». */
  businessType: string
  services: readonly string[]
  /** The towns of a local campaign, the main one first; empty for a national one. */
  towns: readonly string[]
  /** Search Console queries of the site about the trade, most shown first. */
  searchConsole: readonly string[]
}

/** Longer than this, a business type is a sentence (« agence d'acquisition de leads pour… »), not a trade. */
const MAX_TRADE_WORDS = 3

/** The seeds of a research, one group per search of the tool, de-duplicated across groups. */
export function researchSeeds(input: SeedInput): ResearchSeed[][] {
  const seen = new Set<string>()
  const group = (origin: ResearchSeed['origin'], keywords: readonly string[]): ResearchSeed[] =>
    keywords.flatMap((raw) => {
      // « Isolation par l'extérieur (sarking) »: nobody types a parenthesis.
      const keyword = raw.replace(/\s*\([^)]*\)/g, '').trim().replace(/\s+/g, ' ')
      const key = normalizeKeyword(keyword)
      if (!key || seen.has(key) || keyword.length > MAX_PLANNER_SEED_LENGTH || /[\u0000-\u001f\u007f]/.test(keyword)) return []
      seen.add(key)
      return [{ keyword, origin }]
    })

  const own = [...group('request', input.requests), ...group('seed', input.campaignKeywords)]
  const inTowns = group('seed', tradeInTowns(input))
  const services = group('offer', input.services)
  const shown = group('search_console', input.searchConsole)

  const groups = inTowns.length > 0
    ? [own, inTowns, [...own.slice(MAX_PLANNER_SEEDS), ...services, ...shown]]
    : [own, services, [...own.slice(MAX_PLANNER_SEEDS), ...shown]]
  return groups.map((seeds) => seeds.slice(0, MAX_PLANNER_SEEDS)).filter((seeds) => seeds.length > 0).slice(0, MAX_RESEARCH_RUNS)
}

/** ADS-7: the local goes through the keyword, never through the zone. Every trade in the first town, then the second… */
function tradeInTowns(input: SeedInput): string[] {
  if (input.towns.length === 0) return []
  const towns = townsOf(input.towns)
  const trades = [input.campaignKeywords[0] ?? '', input.businessType]
    .map((text) => readTowns(text, towns).rest)
    .filter((trade, index, all) => trade && trade.split(' ').length <= MAX_TRADE_WORDS && all.indexOf(trade) === index)
  return input.towns.flatMap((town) => trades.map((trade) => `${trade} ${town}`))
}

/** A search of the tool that can still be read: made or waiting, within the cache's 30 days. */
export interface ReusableRun {
  id: string
  seeds: readonly string[]
}

export interface RunPlan {
  /** Searches already made or queued that answer some of the seeds. */
  reuse: string[]
  /** The seeds left to ask, one list per search of the tool. */
  ask: string[][]
}

export function planRuns(groups: readonly (readonly ResearchSeed[])[], reusable: readonly ReusableRun[]): RunPlan {
  const wanted = new Set(groups.flat().map((seed) => normalizeKeyword(seed.keyword)))
  const reuse: string[] = []
  for (const run of reusable) {
    const answered = run.seeds.map(normalizeKeyword).filter((key) => wanted.has(key))
    if (answered.length === 0) continue
    reuse.push(run.id)
    for (const key of answered) wanted.delete(key)
  }
  const ask = groups
    .map((group) => group.map((seed) => seed.keyword).filter((keyword) => wanted.has(normalizeKeyword(keyword))))
    .filter((keywords) => keywords.length > 0)
  return { reuse, ask }
}
