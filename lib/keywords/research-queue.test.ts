// ─────────────────────────────────────────────────────────────────────────────
// research-queue — une recherche par passage, et l'arret au premier soupcon (R9)
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it, vi } from 'vitest'
import type { IndexRequestSession } from '@/lib/indexing/request-store'
import { PLANNER_RUNS_PER_DAY, type KeywordMetrics } from '@/src/core/domain/keywords/planner'
import type { PlannerAnswer } from './planner-client'
import { processKeywordResearchQueue, type KeywordResearchDeps } from './research-queue'
import type { KeywordResearchStore, KeywordRun, RunResult } from './store'

const NOW = new Date('2026-12-23T10:20:00Z') // 11 h 20 à Paris

function run(overrides: Partial<KeywordRun> = {}): KeywordRun {
  return {
    id: 'run-1',
    campaign_id: null,
    seeds: ['couvreur', 'réparation toiture'],
    status: 'running',
    outcome: null,
    detail: null,
    mode: null,
    ideas_count: null,
    keywords: [],
    requested_at: '2026-12-23T08:00:00Z',
    started_at: NOW.toISOString(),
    finished_at: null,
    ...overrides,
  }
}

function idea(keyword: string): KeywordMetrics {
  return {
    keyword, volumeLow: 100, volumeHigh: 1000, trend3m: 0, trendYoy: 0,
    competition: 'medium', competitionIndex: 40, bidLow: 1.2, bidHigh: 4.5,
  }
}

interface Harness {
  deps: KeywordResearchDeps
  finished: Array<{ id: string; result: RunResult }>
  askedAgain: Array<{ id: string; detail: string | null }>
  saved: KeywordMetrics[][]
  blocked: Array<{ status: string; detail: string | null }>
  findIdeas: ReturnType<typeof vi.fn>
  claimNext: ReturnType<typeof vi.fn>
}

function harness(options: {
  answer?: PlannerAnswer | Error
  next?: KeywordRun | null
  session?: IndexRequestSession['status']
  startedToday?: number
  planner?: boolean
  saveFails?: boolean
} = {}): Harness {
  const finished: Harness['finished'] = []
  const askedAgain: Harness['askedAgain'] = []
  const saved: Harness['saved'] = []
  const blocked: Harness['blocked'] = []
  const answer = options.answer ?? { outcome: 'ok', detail: null, mode: 'ranges', ideas: [idea('Couvreur'), idea('couvreur'), idea('Réparation toiture')] }
  const findIdeas = vi.fn(async () => {
    if (answer instanceof Error) throw answer
    return answer
  })
  const claimNext = vi.fn(async () => (options.next === undefined ? run() : options.next))
  const store: KeywordResearchStore = {
    enqueue: vi.fn(),
    startedSince: vi.fn(async () => Array.from({ length: options.startedToday ?? 0 }, () => '2026-12-23T09:00:00Z')),
    closeStaleRuns: vi.fn(async () => 0),
    claimNext,
    askAgain: vi.fn(async (id: string, detail: string | null) => { askedAgain.push({ id, detail }) }),
    finishRun: vi.fn(async (id: string, result: RunResult) => { finished.push({ id, result }) }),
    saveMetrics: vi.fn(async (ideas: readonly KeywordMetrics[]) => {
      if (options.saveFails) throw new Error('écriture refusée')
      saved.push([...ideas])
    }),
  }
  const deps: KeywordResearchDeps = {
    store,
    session: {
      session: vi.fn(async () => ({ status: options.session ?? 'ok', detail: null, changed_at: '2026-12-20T10:00:00Z' })),
      blockSession: vi.fn(async (status, detail) => { blocked.push({ status, detail }) }),
    },
    planner: options.planner === false ? null : { findIdeas },
    now: () => NOW,
  }
  return { deps, finished, askedAgain, saved, blocked, findIdeas, claimNext }
}

describe('processKeywordResearchQueue', () => {
  it('sans indexer configure : rien ne tourne', async () => {
    const h = harness({ planner: false })
    const report = await processKeywordResearchQueue(h.deps)
    expect(report).toMatchObject({ status: 'skipped', skipReason: 'not_configured' })
    expect(h.claimNext).not.toHaveBeenCalled()
  })

  it('session Google bloquee : aucune recherche, la file attend la reprise', async () => {
    const h = harness({ session: 'challenge' })
    const report = await processKeywordResearchQueue(h.deps)
    expect(report).toMatchObject({ status: 'skipped', skipReason: 'session_blocked' })
    expect(h.claimNext).not.toHaveBeenCalled()
    expect(h.findIdeas).not.toHaveBeenCalled()
  })

  it('plafond du jour atteint : rien ne part', async () => {
    const h = harness({ startedToday: PLANNER_RUNS_PER_DAY })
    expect(await processKeywordResearchQueue(h.deps)).toMatchObject({ status: 'skipped', skipReason: 'daily_cap' })
    expect(h.claimNext).not.toHaveBeenCalled()
  })

  it('file vide : rien a faire', async () => {
    const h = harness({ next: null })
    expect(await processKeywordResearchQueue(h.deps)).toMatchObject({ status: 'skipped', skipReason: 'nothing_queued' })
    expect(h.findIdeas).not.toHaveBeenCalled()
  })

  it('reponse de Google : volumes en cache, mots-cles normalises et sans doublon sur la recherche', async () => {
    const h = harness()
    const report = await processKeywordResearchQueue(h.deps)
    expect(report).toMatchObject({ status: 'done', outcome: 'ok', ideas: 2, runId: 'run-1' })
    expect(h.findIdeas).toHaveBeenCalledWith(['couvreur', 'réparation toiture'])
    expect(h.saved).toHaveLength(1)
    expect(h.finished).toEqual([{
      id: 'run-1',
      result: { status: 'done', outcome: 'ok', detail: null, mode: 'ranges', keywords: ['couvreur', 'reparation toiture'] },
    }])
  })

  it.each(['login_required', 'challenge'] as const)('%s : la session est bloquee pour tout Chrome, jamais de nouvel essai', async (outcome) => {
    const h = harness({ answer: { outcome, detail: 'Google demande une vérification', mode: null, ideas: [] } })
    const report = await processKeywordResearchQueue(h.deps)
    expect(report).toMatchObject({ status: 'stopped', outcome })
    expect(h.blocked).toEqual([{ status: outcome, detail: 'Google demande une vérification' }])
    expect(h.finished[0].result).toMatchObject({ status: 'failed', outcome })
    expect(h.askedAgain).toEqual([])
    expect(h.findIdeas).toHaveBeenCalledTimes(1)
    expect(h.saved).toEqual([])
  })

  it('sans reponse une premiere fois : redemandee au prochain passage, la session reste ouverte', async () => {
    const h = harness({ answer: { outcome: 'failed', detail: 'indexer occupé', mode: null, ideas: [] } })
    const report = await processKeywordResearchQueue(h.deps)
    expect(report).toMatchObject({ status: 'done', outcome: 'failed' })
    expect(h.blocked).toEqual([])
    expect(h.askedAgain).toEqual([{ id: 'run-1', detail: 'indexer occupé' }])
    expect(h.finished).toEqual([])
    expect(h.findIdeas).toHaveBeenCalledTimes(1)
  })

  it('deja redemandee une fois : pas de deuxieme relance, la recherche est abandonnee', async () => {
    const h = harness({ next: run({ outcome: 'failed' }), answer: { outcome: 'failed', detail: 'Pas de résultats en 2 min.', mode: null, ideas: [] } })
    await processKeywordResearchQueue(h.deps)
    expect(h.askedAgain).toEqual([])
    expect(h.finished).toEqual([{ id: 'run-1', result: { status: 'failed', outcome: 'failed', detail: 'Pas de résultats en 2 min.', mode: null, keywords: [] } }])
  })

  it('reponse au second essai : la recherche est faite, comme les autres', async () => {
    const h = harness({ next: run({ outcome: 'failed', detail: 'Pas de résultats en 2 min.' }) })
    await processKeywordResearchQueue(h.deps)
    expect(h.finished[0].result).toMatchObject({ status: 'done', outcome: 'ok', detail: null })
  })

  it('erreur apres la reclamation : la recherche ne reste pas « en cours »', async () => {
    const h = harness({ saveFails: true })
    const report = await processKeywordResearchQueue(h.deps)
    expect(report).toMatchObject({ status: 'failed', error: 'écriture refusée' })
    expect(h.askedAgain).toEqual([{ id: 'run-1', detail: expect.stringContaining('écriture refusée') }])
  })

  it('erreur avant toute reclamation : rien a fermer', async () => {
    const h = harness()
    h.deps.session.session = vi.fn(async () => { throw new Error('base injoignable') })
    const report = await processKeywordResearchQueue(h.deps)
    expect(report).toMatchObject({ status: 'failed', error: 'base injoignable' })
    expect(h.finished).toEqual([])
    expect(h.findIdeas).not.toHaveBeenCalled()
  })

  it('ferme d abord les recherches coupees par un redemarrage', async () => {
    const h = harness({ next: null })
    vi.mocked(h.deps.store.closeStaleRuns).mockResolvedValueOnce(2)
    const report = await processKeywordResearchQueue(h.deps)
    expect(report.closedStale).toBe(2)
    expect(vi.mocked(h.deps.store.closeStaleRuns).mock.calls[0][0]).toEqual(new Date('2026-12-23T10:05:00Z'))
  })
})
