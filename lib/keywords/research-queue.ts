// ─────────────────────────────────────────────────────────────────────────────
// The keyword research queue — one Keyword Planner search per pass (M3, ADS-4, ADS-5)
// SEO Engine - Called by the scheduler, outside the indexing passes.
// ─────────────────────────────────────────────────────────────────────────────
//
// A search asked for (POST /api/keyword-research) waits in
// `keyword_research_runs`. Each pass takes the oldest one and hands it to the
// indexer's Chrome, under the rules of R9:
//
//   - one search per pass, a few passes a day, PLANNER_RUNS_PER_DAY at most;
//   - the Google session is the indexing one (same Chrome profile, same
//     account): blocked there, nothing runs here, and the reverse;
//   - sign-in page or challenge: the session is blocked for EVERY Chrome action
//     until someone signs in again and presses « Reprendre ». Never a retry.
//   - no answer (a page that never loads, a restart mid-search): asked again
//     once, at the next pass, then left as failed for the operator to relaunch.

import { indexerFromEnv } from '@/lib/indexing/requester'
import { supabaseIndexRequestStore, type IndexRequestStore } from '@/lib/indexing/request-store'
import { normalizeKeyword, runsLeftToday, STALE_RUN_MINUTES, stopsTheSession, type PlannerOutcome } from '@/src/core/domain/keywords/planner'
import { keywordPlannerFromEnv, type KeywordPlanner } from './planner-client'
import { supabaseKeywordResearchStore, type KeywordResearchStore, type KeywordRun, type RunResult } from './store'

export interface KeywordResearchDeps {
  store: KeywordResearchStore
  /** The Google session of the indexer, shared with « Demander l'indexation ». */
  session: Pick<IndexRequestStore, 'session' | 'blockSession'>
  /** `null` when INDEXER_URL / INDEXER_TOKEN are not set: the feature is off. */
  planner: KeywordPlanner | null
  now(): Date
}

export function defaultKeywordResearchDeps(): KeywordResearchDeps {
  return {
    store: supabaseKeywordResearchStore,
    session: supabaseIndexRequestStore,
    // Same switch as the indexing requests: no indexer, no Chrome action at all.
    planner: indexerFromEnv() ? keywordPlannerFromEnv() : null,
    now: () => new Date(),
  }
}

export interface KeywordResearchReport {
  status: 'done' | 'skipped' | 'stopped' | 'failed'
  skipReason: 'not_configured' | 'session_blocked' | 'daily_cap' | 'nothing_queued' | null
  runId: string | null
  outcome: PlannerOutcome | null
  ideas: number
  /** Runs found cut by a restart on this pass, asked again or closed. */
  closedStale: number
  error: string | null
}

const DAY_MS = 86_400_000

export async function processKeywordResearchQueue(
  deps: KeywordResearchDeps = defaultKeywordResearchDeps()
): Promise<KeywordResearchReport> {
  const report: KeywordResearchReport = {
    status: 'done', skipReason: null, runId: null, outcome: null, ideas: 0, closedStale: 0, error: null,
  }
  const { planner, store } = deps
  if (!planner) return { ...report, status: 'skipped', skipReason: 'not_configured' }

  let claimed: KeywordRun | null = null
  try {
    const now = deps.now()
    report.closedStale = await store.closeStaleRuns(new Date(now.getTime() - STALE_RUN_MINUTES * 60_000), now)

    const session = await deps.session.session()
    if (session.status !== 'ok') {
      console.warn(`[mots-cles] en pause depuis ${session.changed_at} : session Google ${session.status}, reconnexion attendue`)
      return { ...report, status: 'skipped', skipReason: 'session_blocked' }
    }
    if (runsLeftToday(await store.startedSince(new Date(now.getTime() - 2 * DAY_MS)), now) === 0) {
      return { ...report, status: 'skipped', skipReason: 'daily_cap' }
    }

    const run = await store.claimNext(now)
    if (!run) return { ...report, status: 'skipped', skipReason: 'nothing_queued' }
    claimed = run
    report.runId = run.id

    const answer = await planner.findIdeas(run.seeds)
    const answeredAt = deps.now()
    report.outcome = answer.outcome

    if (stopsTheSession(answer.outcome)) {
      await deps.session.blockSession(answer.outcome, answer.detail, answeredAt)
      await store.finishRun(run.id, result('failed', answer.outcome, answer.detail), answeredAt)
      console.error(`[mots-cles] ARRÊT : ${answer.outcome}, plus aucune action de Chrome avant reconnexion`, answer.detail)
      return { ...report, status: 'stopped' }
    }
    if (answer.outcome === 'failed') {
      const again = await askAgainOnce(store, run, answer.detail, answeredAt)
      console.warn(`[mots-cles] recherche ${run.id} sans réponse, ${again ? 'redemandée au prochain passage' : 'pour la seconde fois : abandonnée'} : ${answer.detail}`)
      return report
    }

    await store.saveMetrics(answer.ideas, answeredAt)
    const keywords = [...new Set(answer.ideas.map((idea) => normalizeKeyword(idea.keyword)).filter(Boolean))]
    await store.finishRun(run.id, { ...result('done', 'ok', answer.detail), mode: answer.mode, keywords }, answeredAt)
    report.ideas = keywords.length
    console.log(`[mots-cles] recherche ${run.id} : ${keywords.length} mots-clés (${answer.mode ?? 'sans volume'})`)
    return report
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (claimed) {
      // Best effort: the run must not stay « running » for the next pass to close.
      await askAgainOnce(store, claimed, `Erreur du moteur : ${message}`, deps.now()).catch(() => undefined)
    }
    console.error('[mots-cles] passage en erreur', message)
    return { ...report, status: 'failed', error: message }
  }
}

/** False when this was its second try: the run is then closed as failed. */
async function askAgainOnce(store: KeywordResearchStore, run: KeywordRun, detail: string | null, now: Date): Promise<boolean> {
  if (run.outcome === null) {
    await store.askAgain(run.id, detail)
    return true
  }
  await store.finishRun(run.id, result('failed', 'failed', detail), now)
  return false
}

function result(status: RunResult['status'], outcome: PlannerOutcome, detail: string | null): RunResult {
  return { status, outcome, detail, mode: null, keywords: [] }
}
