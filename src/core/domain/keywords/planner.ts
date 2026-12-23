// ─────────────────────────────────────────────────────────────────────────────
// The Keyword Planner, as the engine sees it — pure rules (M3, ADS-2 to ADS-7)
// docs/cadrage-mots-cles.md § 3 (ADS), R9
// ─────────────────────────────────────────────────────────────────────────────
//
// Volumes come from Google Ads' Keyword Planner, opened by the indexer's
// Chrome on the owner's account (decisions 1, 2, 15). Google does not support a
// robot driving its interface: the rules below keep it rare and human-paced,
// and stop at the first sign of suspicion (R9) — exactly as « Demander
// l'indexation » does, on the same session.

import { normalizeForMatch } from '../text/text-utils'
import { parisDay } from '../client-space/overview'

/** What the indexer answered — the contract with the `indexer` container (indexer/src/planner-screen.ts). */
export type PlannerOutcome = 'ok' | 'login_required' | 'challenge' | 'failed'

export const PLANNER_OUTCOMES: readonly PlannerOutcome[] = ['ok', 'login_required', 'challenge', 'failed']

/** Session lost or challenge: every Chrome action stops until someone signs in again (ADS-4). */
export function stopsTheSession(outcome: PlannerOutcome): outcome is 'login_required' | 'challenge' {
  return outcome === 'login_required' || outcome === 'challenge'
}

export type Competition = 'low' | 'medium' | 'high' | 'unknown'

/** One keyword and what Google Ads says of it (ADS-6). */
export interface KeywordMetrics {
  keyword: string
  /** Monthly searches as bounds: equal for an exact figure, a range otherwise; null when Google gave none. */
  volumeLow: number | null
  volumeHigh: number | null
  /** Percent change over three months and over a year. */
  trend3m: number | null
  trendYoy: number | null
  competition: Competition | null
  /** 0 to 100. */
  competitionIndex: number | null
  /** Top of page bid, in euros. */
  bidLow: number | null
  bidHigh: number | null
}

/** Google's tool takes 10 seeds at most per search (ADS-1). */
export const MAX_PLANNER_SEEDS = 10

/** Longer than this, a seed is a sentence, not a search (the indexer refuses it too). */
export const MAX_PLANNER_SEED_LENGTH = 80

/**
 * Searches waiting at most. Three passes a day drain about twenty in a week: a
 * longer queue means a screen asking in a loop, not a person.
 */
export const MAX_PENDING_RUNS = 20

/** Volumes are read on France; the local goes through the keyword itself (ADS-7, M0). */
export const PLANNER_ZONE = 'FR'
export const PLANNER_LANGUAGE = 'fr'

/** A volume is an average over twelve months: read again after a month, not before (ADS-6). */
export const KEYWORD_METRICS_TTL_DAYS = 30

/**
 * Searches per Paris day, all campaigns together (R9): a person's use of the
 * tool. A campaign's research takes 3 to 6; the six campaigns, a month's
 * research, about thirty — spread over a week or two.
 */
export const PLANNER_RUNS_PER_DAY = 4

/** A run still « running » after this was cut (a deploy restarts Chrome): it is closed as failed. */
export const STALE_RUN_MINUTES = 15

const DAY_MS = 86_400_000

/** « the same keyword » for the cache: case, accents and punctuation aside. */
export function normalizeKeyword(keyword: string): string {
  return normalizeForMatch(keyword).replace(/\s+/g, ' ')
}

/** A list of keywords, de-duplicated, in batches the tool accepts (ADS-2). */
export function seedBatches(keywords: readonly string[]): string[][] {
  const seen = new Set<string>()
  const unique: string[] = []
  for (const keyword of keywords) {
    const trimmed = keyword.trim().replace(/\s+/g, ' ')
    const key = normalizeKeyword(trimmed)
    if (!key || seen.has(key)) continue
    seen.add(key)
    unique.push(trimmed)
  }
  const batches: string[][] = []
  for (let index = 0; index < unique.length; index += MAX_PLANNER_SEEDS) {
    batches.push(unique.slice(index, index + MAX_PLANNER_SEEDS))
  }
  return batches
}

export function isFresh(fetchedAt: string, now: Date): boolean {
  return now.getTime() - new Date(fetchedAt).getTime() < KEYWORD_METRICS_TTL_DAYS * DAY_MS
}

/** Searches left today, from the start times of the runs already made (Paris day). */
export function runsLeftToday(startedAt: readonly string[], now: Date): number {
  const today = parisDay(now)
  const done = startedAt.filter((iso) => parisDay(new Date(iso)) === today).length
  return Math.max(0, PLANNER_RUNS_PER_DAY - done)
}
