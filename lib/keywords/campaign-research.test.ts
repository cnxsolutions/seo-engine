// ─────────────────────────────────────────────────────────────────────────────
// campaign-research — from the operator's click to the subjects (M4)
// ─────────────────────────────────────────────────────────────────────────────

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateJson } from '@/lib/ai/provider'
import { WRONG_ZONE_DETAIL } from '@/indexer/src/planner-screen'
import type { SafeCampaign } from '@/lib/db'
import type { SiteInventory } from '@/src/core/domain/existing/inventory'
import { MAX_PENDING_RUNS, normalizeKeyword, type KeywordMetrics } from '@/src/core/domain/keywords/planner'
import type { OfferProfileFields } from '@/src/core/domain/offer/profile'
import { buildReadyResearches, defaultCampaignResearchDeps, refreshOldestResearch, startCampaignResearch, type CampaignResearchDeps } from './campaign-research'
import type { CampaignResearch, CampaignResearchStore, ResearchRun } from './campaign-store'
import type { Prompt } from './grouping'
import type { ResearchPayload } from './subjects'

vi.mock('@/lib/ai/provider', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/ai/provider')>()), generateJson: vi.fn(async () => '{}') }))

const NOW = new Date('2026-12-23T12:00:00Z')

const campaign = {
  id: 'c1', site_id: 's1', name: 'Couvreur', business_name: 'Rénovation BT', business_type: 'Couvreur',
  keywords: ['couvreur Châlons-en-Champagne'], communes: ['Châlons-en-Champagne'], department: 'Marne', site: { name: 'Rénovation BT', url: 'https://x.fr' },
} as unknown as SafeCampaign

const offer: OfferProfileFields = {
  services: [{ name: 'Démoussage de toiture', description: '', audience: '' }], areas: ['Marne'], approach: '', guarantees: [], proofs: [],
  pricingPolicy: 'never', priceRanges: [], exclusions: ['bac acier'],
}

const research: CampaignResearch = {
  id: 'r1', campaign_id: 'c1', site_id: 's1', seeds: [{ keyword: 'couvreur Châlons-en-Champagne', origin: 'seed' }], run_ids: ['run-1'], status: 'searching',
  detail: null, subjects_count: null, keywords_count: null, summary: {}, requested_at: NOW.toISOString(), built_at: null,
}

const metric = (keyword: string, low: number | null, high: number | null) =>
  ({ keyword, volumeLow: low, volumeHigh: high, competition: 'low', bidHigh: null }) as KeywordMetrics

function harness(options: {
  offer?: OfferProfileFields | null
  campaign?: SafeCampaign | null
  active?: boolean
  pending?: number
  runs?: ResearchRun[]
  /** The searches it waits for, when some no longer exist. */
  asked?: string[]
  completeZone?: boolean
  metrics?: KeywordMetrics[]
  /** What the model says of every search; it keeps them all, one page each, by default. */
  verdict?: string
  modelError?: Error
  claimed?: boolean
  suggestions?: string[]
} = {}) {
  const saved: ResearchPayload[] = []
  const store = {
    hasActiveResearch: vi.fn(async () => options.active ?? false),
    reusableRuns: vi.fn(async () => []),
    startResearch: vi.fn(async (): Promise<string | null> => 'r1'),
    campaignsToRefresh: vi.fn(async (): Promise<string[]> => []),
    searchingResearches: vi.fn(async () => [{ ...research, run_ids: options.asked ?? (options.runs ?? [{ id: 'run-1' }]).map((run) => run.id) }]),
    runsOf: vi.fn(async () => options.runs ?? [{ id: 'run-1', status: 'done' as const, outcome: 'ok' as const, detail: null, finished_at: null, seeds: [], keywords: ['couvreur epernay', 'bac acier couvreur'] }]),
    claimBuilding: vi.fn(async () => options.claimed ?? true),
    note: vi.fn(async () => {}),
    failResearch: vi.fn(async () => {}),
    failStaleBuilds: vi.fn(async () => 0),
    openRequests: vi.fn(async () => [{ keyword: 'zinguerie', city: 'Épernay' }]),
    decidedSubjects: vi.fn(async () => []),
    keptElsewhere: vi.fn(async () => []),
    save: vi.fn(async (_id: string, payload: ResearchPayload) => {
      saved.push(payload)
      return { subjects: payload.subjects.length, keywords: payload.keywords.length }
    }),
  } satisfies CampaignResearchStore
  const known = options.metrics ?? [metric('couvreur chalons en champagne', 100, 1000), metric('couvreur epernay', 100, 1000), metric('bac acier couvreur', 100, 1000)]
  const deps = {
    store,
    campaign: vi.fn(async () => (options.campaign === undefined ? campaign : options.campaign)),
    offer: vi.fn(async () => (options.offer === undefined ? offer : options.offer)),
    searchConsole: vi.fn(async () => []),
    inventory: vi.fn(async () => ({ siteId: 's1', entries: [], takenPaths: new Set(), freshness: { state: 'fresh' }, crawledCount: 0, publishedCount: 0, truncated: false }) as unknown as SiteInventory),
    zoneTowns: vi.fn(async () => ({ names: ['Châlons-en-Champagne', 'Marne', 'Épernay'], cities: ['Châlons-en-Champagne', 'Épernay'], complete: options.completeZone ?? true })),
    suggestions: vi.fn(async () => options.suggestions ?? []),
    metrics: vi.fn(async () => new Map(known.map((row) => [normalizeKeyword(row.keyword), row]))),
    pendingRuns: vi.fn(async () => options.pending ?? 0),
    ask: vi.fn(async ({ userPrompt }: Prompt) => {
      if (options.modelError) throw options.modelError
      const searches = [...userPrompt.matchAll(/^- (.+) \((?:sans mesure|au moins|\d).*\)$/gm)].map(([, search]) => search)
      return JSON.stringify(
        userPrompt.includes('"verdicts"')
          ? { verdicts: searches.map((search) => [search, options.verdict ?? 'garde']) }
          : { groups: searches.map((search) => ({ k: [search], intent: 'local', parent: null })) }
      )
    }),
    now: () => NOW,
  } satisfies CampaignResearchDeps
  return { deps, store, saved }
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('startCampaignResearch', () => {
  it('queues one search per kind of seed and remembers which ones it waits for', async () => {
    const { deps, store } = harness()
    const outcome = await startCampaignResearch('c1', deps)
    expect(outcome).toMatchObject({ kind: 'started', newSearches: 2, reusedSearches: 0 })
    expect(store.startResearch).toHaveBeenCalledWith(
      expect.objectContaining({ siteId: 's1', reuse: [], ask: [['zinguerie Épernay', 'couvreur Châlons-en-Champagne'], ['Démoussage de toiture']] })
    )
  })

  it('asks nothing again when a recent search answered every seed', async () => {
    const { deps, store } = harness()
    store.reusableRuns.mockResolvedValue([{ id: 'old', seeds: ['zinguerie épernay', 'couvreur chalons en champagne', 'demoussage de toiture'] }] as never)
    expect(await startCampaignResearch('c1', deps)).toMatchObject({ kind: 'started', newSearches: 0, reusedSearches: 1 })
    expect(store.startResearch).toHaveBeenCalledWith(expect.objectContaining({ reuse: ['old'], ask: [] }))
  })

  it('finds the research another click has just started', async () => {
    const { deps, store } = harness()
    store.startResearch.mockResolvedValue(null)
    expect(await startCampaignResearch('c1', deps)).toEqual({ kind: 'already_running' })
  })

  it.each([
    ['not_found', { campaign: null }],
    ['no_offer', { offer: null }],
    ['already_running', { active: true }],
    ['queue_full', { pending: MAX_PENDING_RUNS - 1 }],
  ] as const)('stops at %s, before queueing anything', async (kind, options) => {
    const { deps, store } = harness(options)
    expect(await startCampaignResearch('c1', deps)).toEqual({ kind })
    expect(store.startResearch).not.toHaveBeenCalled()
  })
})

describe('refreshOldestResearch', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('asks again for one campaign a day, on volumes of more than a month', async () => {
    const { deps, store } = harness()
    store.campaignsToRefresh.mockResolvedValue(['c1', 'c2'])
    expect(await refreshOldestResearch(deps)).toBe('c1')
    expect(store.campaignsToRefresh).toHaveBeenCalledWith(new Date('2026-11-23T12:00:00Z'))
    expect(store.startResearch).toHaveBeenCalledTimes(1)
  })

  it('goes on to the next campaign when one cannot be researched', async () => {
    const { deps, store } = harness()
    store.campaignsToRefresh.mockResolvedValue(['c1', 'c2'])
    deps.offer.mockResolvedValueOnce(null)
    expect(await refreshOldestResearch(deps)).toBe('c2')
  })

  it('stops at a full queue: tomorrow will do', async () => {
    const { deps, store } = harness({ pending: MAX_PENDING_RUNS })
    store.campaignsToRefresh.mockResolvedValue(['c1', 'c2'])
    expect(await refreshOldestResearch(deps)).toBeNull()
    expect(deps.campaign).toHaveBeenCalledTimes(1)
  })

  it('asks nothing when every volume is recent', async () => {
    const { deps, store } = harness()
    expect(await refreshOldestResearch(deps)).toBeNull()
    expect(store.startResearch).not.toHaveBeenCalled()
  })
})

describe('buildReadyResearches', () => {
  it('turns the answers into subjects, the exclusions of the sheet left out', async () => {
    const { deps, saved } = harness()
    expect(await buildReadyResearches(deps)).toEqual({ built: ['r1'], failed: [], waiting: 0 })
    expect(saved[0].subjects.map((subject) => subject.main_keyword)).toEqual(['couvreur Châlons-en-Champagne', 'couvreur epernay'])
    expect(saved[0].keywords).toContainEqual(expect.objectContaining({ keyword: 'bac acier couvreur', reason: 'exclu' }))
    expect(deps.suggestions).not.toHaveBeenCalled()
  })

  it('waits while one of its searches has not answered', async () => {
    const { deps, store } = harness({ runs: [{ id: 'run-1', status: 'done', outcome: 'ok', detail: null, finished_at: null, seeds: [], keywords: [] }, { id: 'run-2', status: 'pending', outcome: null, detail: null, finished_at: null, seeds: [], keywords: [] }] })
    expect(await buildReadyResearches(deps)).toEqual({ built: [], failed: [], waiting: 1 })
    expect(store.claimBuilding).not.toHaveBeenCalled()
  })

  it('leaves alone a research another pass took', async () => {
    const { deps } = harness({ claimed: false })
    expect(await buildReadyResearches(deps)).toEqual({ built: [], failed: [], waiting: 0 })
    expect(deps.ask).not.toHaveBeenCalled()
  })

  it('asks the search boxes when Google Ads measures nothing, and warns about it', async () => {
    const { deps, store, saved } = harness({ metrics: [], suggestions: ['couvreur chalons avis'] })
    await buildReadyResearches(deps)
    expect(deps.suggestions).toHaveBeenCalledOnce()
    expect(saved[0].keywords.map((row) => row.origin)).toContain('suggestion')
    expect(store.note).toHaveBeenCalledWith('r1', expect.stringContaining('Google Ads ne donne aucun volume'))
  })

  it('says a search failed when the others were enough', async () => {
    const { deps, store } = harness({
      runs: [{ id: 'run-1', status: 'done', outcome: 'ok', detail: null, finished_at: null, seeds: [], keywords: ['couvreur epernay'] }, { id: 'run-2', status: 'failed', outcome: 'failed', detail: 'x', finished_at: null, seeds: [], keywords: [] }],
    })
    await buildReadyResearches(deps)
    expect(store.note).toHaveBeenCalledWith('r1', expect.stringContaining('1 recherche sur 2'))
  })

  it('counts a search deleted with the campaign that asked for it as missing', async () => {
    const { deps, store } = harness({ asked: ['run-1', 'gone'], runs: [{ id: 'run-1', status: 'done', outcome: 'ok', detail: null, finished_at: null, seeds: [], keywords: ['couvreur epernay'] }] })
    await buildReadyResearches(deps)
    expect(store.note).toHaveBeenCalledWith('r1', expect.stringContaining('1 recherche sur 2'))
  })

  it('says when the towns of the zone could not all be read, and nothing when all went well', async () => {
    const partial = harness({ completeZone: false })
    await buildReadyResearches(partial.deps)
    expect(partial.store.note).toHaveBeenCalledWith('r1', expect.stringContaining('villes de la zone'))
    const whole = harness()
    await buildReadyResearches(whole.deps)
    expect(whole.store.note).toHaveBeenCalledWith('r1', null)
  })

  it('writes nothing when Search Console cannot be read: every subject would look new', async () => {
    const { deps, store, saved } = harness()
    deps.searchConsole.mockRejectedValue(new Error('Search Console illisible en base'))
    expect((await buildReadyResearches(deps)).failed).toEqual(['r1'])
    expect(saved).toEqual([])
    expect(store.failResearch).toHaveBeenCalledOnce()
  })

  it('keeps the list of what was set aside when nothing else is left', async () => {
    const { deps, saved } = harness({ verdict: 'hors-offre' })
    expect((await buildReadyResearches(deps)).built).toEqual(['r1'])
    expect(saved[0]).toMatchObject({ subjects: [], summary: { discarded: { 'hors-offre': 2 } } })
  })

  it.each([
    ['login_required', 'se reconnecter'],
    ['failed', 'n’a répondu à aucune'],
  ] as const)('gives the operator a reason they can act on, never the text of Google’s page (%s)', async (outcome, reason) => {
    const { deps, store } = harness({ runs: [{ id: 'run-1', status: 'failed', outcome, detail: 'Pas de résultats en 2 min. search Rechercher Apparence', finished_at: null, seeds: [], keywords: [] }] })
    expect((await buildReadyResearches(deps)).failed).toEqual(['r1'])
    expect(store.failResearch).toHaveBeenCalledWith('r1', expect.stringContaining(reason))
    expect(store.failResearch).not.toHaveBeenCalledWith('r1', expect.stringContaining('Apparence'))
  })

  it('passes on the setting to put right in Google Ads', async () => {
    const { deps, store } = harness({ runs: [{ id: 'run-1', status: 'failed', outcome: 'failed', detail: WRONG_ZONE_DETAIL, finished_at: null, seeds: [], keywords: [] }] })
    await buildReadyResearches(deps)
    expect(store.failResearch).toHaveBeenCalledWith('r1', expect.stringContaining('Lieu → France'))
  })

  it('keeps the detail of an unexpected failure in the server’s log', async () => {
    const { deps, store, saved } = harness({ modelError: new Error('401 invalid x-api-key') })
    await buildReadyResearches(deps)
    expect(saved).toEqual([])
    expect(store.failResearch).toHaveBeenCalledWith('r1', expect.not.stringContaining('401'))
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('401'))
  })
})

describe('who sorts the keywords', () => {
  it('is Sonnet, whatever the state of the OpenAI account', async () => {
    await defaultCampaignResearchDeps().ask({ systemPrompt: 's', userPrompt: 'u' })

    expect(vi.mocked(generateJson)).toHaveBeenCalledWith(expect.objectContaining({ model: 'claude-sonnet', systemPrompt: 's', userPrompt: 'u' }))
  })
})
