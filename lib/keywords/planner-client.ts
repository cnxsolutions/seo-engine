// ─────────────────────────────────────────────────────────────────────────────
// The Keyword Planner, through the `indexer` container (M3, ADS-1)
// SEO Engine - One call: « find keyword ideas for these seeds ».
// ─────────────────────────────────────────────────────────────────────────────
//
// Same container, same token and same lock as « Demander l'indexation »
// (lib/indexing/requester.ts): the indexer exposes actions, never the browser.
// Without INDEXER_URL and INDEXER_TOKEN the feature is off.

import { z } from 'zod'
import { MAX_PLANNER_SEEDS, PLANNER_OUTCOMES, type KeywordMetrics, type PlannerOutcome } from '@/src/core/domain/keywords/planner'

/** Google Ads loads slowly, the export takes its time: 2 to 3 minutes in the trial, 8 at worst. */
const REQUEST_TIMEOUT_MS = 8 * 60 * 1000

/** The indexer caps an export at 3 000 ideas (indexer/src/planner-export.ts). */
const MAX_IDEAS = 3_000

export interface PlannerAnswer {
  outcome: PlannerOutcome
  detail: string | null
  mode: 'ranges' | 'exact' | null
  ideas: KeywordMetrics[]
}

export interface KeywordPlanner {
  findIdeas(seeds: readonly string[]): Promise<PlannerAnswer>
}

const nullableNumber = z.number().finite().nullable()

const ANSWER = z.object({
  outcome: z.enum(PLANNER_OUTCOMES as [PlannerOutcome, ...PlannerOutcome[]]),
  detail: z.string().max(2000).nullable(),
  mode: z.enum(['ranges', 'exact']).nullable(),
  ideas: z
    .array(
      z.object({
        keyword: z.string().min(1).max(200),
        volumeLow: nullableNumber,
        volumeHigh: nullableNumber,
        trend3m: nullableNumber,
        trendYoy: nullableNumber,
        competition: z.enum(['low', 'medium', 'high', 'unknown']).nullable(),
        competitionIndex: nullableNumber,
        bidLow: nullableNumber,
        bidHigh: nullableNumber,
      })
    )
    .max(MAX_IDEAS),
})

function failed(detail: string): PlannerAnswer {
  return { outcome: 'failed', detail, mode: null, ideas: [] }
}

/** Only INDEXER_URL and INDEXER_TOKEN are read from it. */
export function keywordPlannerFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
  fetchImpl: typeof fetch = fetch
): KeywordPlanner | null {
  const base = env.INDEXER_URL?.trim().replace(/\/+$/, '')
  const token = env.INDEXER_TOKEN?.trim()
  if (!base || !token) return null

  return {
    async findIdeas(seeds) {
      if (seeds.length === 0 || seeds.length > MAX_PLANNER_SEEDS) {
        return failed(`1 à ${MAX_PLANNER_SEEDS} mots-clés par recherche, ${seeds.length} reçus.`)
      }
      try {
        const response = await fetchImpl(`${base}/keyword-ideas`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ seeds }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        })
        if (response.status === 409) return failed('indexer occupé : une autre action tourne dans Chrome.')
        if (!response.ok) return failed(`indexer : HTTP ${response.status}`)
        const answer = ANSWER.safeParse(await response.json())
        return answer.success ? answer.data : failed('indexer : réponse illisible')
      } catch (error) {
        return failed(`indexer injoignable : ${error instanceof Error ? error.message : String(error)}`)
      }
    },
  }
}
