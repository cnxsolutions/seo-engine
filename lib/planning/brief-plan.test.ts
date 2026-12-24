// The pure half of the planner: which subject takes which day, what the model
// is asked, and what is kept of its answer. The whole flow, with its reads and
// its writes, is in brief-plan.flow.test.ts.

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/ai/provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ai/provider')>()),
  generateJson: vi.fn(),
}))

import { generateJson } from '@/lib/ai/provider'
import { normalizeOfferFields } from '@/src/core/domain/offer/profile'
import type { Campaign } from '@/lib/types'
import type { WaitingRequest } from '@/src/core/domain/keyword-requests/consumption'
import {
  buildPrompt,
  decideRequest,
  pageOfSubject,
  planPages,
  planningReader,
  withCycleBriefs,
  writePlanBriefs,
  type PlannedPage,
} from './brief-plan'
import { CAMPAIGN, briefItem, knowledgeOf, pageEntry, siteWith, subject } from './planning.fixture'

const DAYS = ['2026-12-24', '2026-12-26', '2026-12-28']
const NATIONAL = { ...CAMPAIGN, communes: [], department: '' } as Campaign

const request = (keyword: string, overrides: Partial<WaitingRequest> = {}): WaitingRequest => ({
  id: `request-${keyword}`, keyword, city: null, desired_by: null, created_at: '2026-12-20T10:00:00Z', deferred_cycles: 0, ...overrides,
})

const answer = (items: unknown[]) => vi.mocked(generateJson).mockResolvedValue(JSON.stringify({ items }))

beforeEach(() => {
  vi.resetAllMocks()
  answer([])
})

describe('pageOfSubject', () => {
  it('writes for the town the subject names, or for the main one', () => {
    const knowledge = knowledgeOf()
    expect(pageOfSubject(knowledge, DAYS[0], subject('chauffe eau sainte savine')).city).toBe('Sainte-Savine')
    expect(pageOfSubject(knowledge, DAYS[0], subject('chauffe eau')).city).toBe('Troyes')
  })

  it('names no town on a national campaign', () => {
    const knowledge = knowledgeOf({ campaign: NATIONAL, cities: [], towns: [] })
    expect(pageOfSubject(knowledge, DAYS[0], subject('chauffe eau')).city).toBe('')
  })
})

describe('planPages', () => {
  it('gives one day to each subject, best first', () => {
    const queue = [subject('chauffe eau troyes'), subject('fuite eau troyes'), subject('debouchage troyes'), subject('robinet troyes')]
    const { pages } = planPages({ days: DAYS, queue, requests: [], knowledge: knowledgeOf() })
    expect(pages.map(({ day, keyword }) => [day, keyword])).toEqual([
      [DAYS[0], 'chauffe eau troyes'],
      [DAYS[1], 'fuite eau troyes'],
      [DAYS[2], 'debouchage troyes'],
    ])
  })

  it('leaves days empty rather than making a subject up', () => {
    const { pages } = planPages({ days: DAYS, queue: [subject('chauffe eau troyes')], requests: [], knowledge: knowledgeOf() })
    expect(pages).toHaveLength(1)
  })

  it('puts the client requests first, a third of the days at most', () => {
    const { pages } = planPages({
      days: DAYS,
      queue: [subject('chauffe eau troyes'), subject('fuite eau troyes')],
      requests: [request('recherche de fuite', { created_at: '2026-12-21T10:00:00Z' }), request('salle de bain')],
      knowledge: knowledgeOf(),
    })
    expect(pages.map(({ keyword, requestId }) => [keyword, requestId ?? null])).toEqual([
      ['salle de bain', 'request-salle de bain'],
      ['chauffe eau troyes', null],
      ['fuite eau troyes', null],
    ])
  })

  it('a request takes its subject with it: no second page on the same search', () => {
    const proposed = subject('salle de bain troyes', { validated: false })
    const { pages } = planPages({
      days: DAYS,
      queue: [subject('salle de bains troyes'), proposed, subject('fuite eau troyes')],
      requests: [request('salle de bain')],
      knowledge: knowledgeOf(),
    })
    expect(pages.map(({ keyword }) => keyword)).toEqual(['salle de bain', 'fuite eau troyes'])
    expect(pages[0].subject?.main_keyword).toBe('salle de bains troyes')
  })

  it('says what the site already carries, for a request and for a subject', () => {
    const plan = planPages({
      days: DAYS,
      queue: [subject('plombier troyes'), subject('fuite eau troyes')],
      requests: [request('plombier')],
      knowledge: knowledgeOf(),
    })
    expect(plan.coveredRequests).toEqual([{ id: 'request-plombier', reasons: [expect.stringContaining('/plombier-troyes')] }])
    expect(plan.coveredSubjects.map((covered) => covered.subject.main_keyword)).toEqual(['plombier troyes'])
    expect(plan.pages.map(({ keyword }) => keyword)).toEqual(['fuite eau troyes'])
  })
})

describe('decideRequest', () => {
  const decide = (keyword: string, options: { city?: string; queue?: ReturnType<typeof subject>[]; taken?: string[] } = {}) => {
    const knowledge = knowledgeOf()
    return decideRequest({
      request: { id: 'request-1', keyword, city: options.city ?? null },
      day: DAYS[0],
      queue: options.queue ?? [],
      taken: options.taken ?? [],
      knowledge,
      reader: planningReader(knowledge),
    })
  }

  it('keeps the words and the town of the client, even when no research knows them', () => {
    expect(decide('salle de bain', { city: 'Sainte-Savine' })).toEqual({
      kind: 'write',
      page: { day: DAYS[0], keyword: 'salle de bain', city: 'Sainte-Savine', subject: null, requestId: 'request-1' },
    })
  })

  it('does not take the subject of another town', () => {
    const decision = decide('salle de bain', { city: 'Sainte-Savine', queue: [subject('salle de bain troyes')] })
    expect(decision).toMatchObject({ kind: 'write', page: { subject: null } })
  })

  it('knows a page of the cycle answers it already', () => {
    expect(decide('fuite eau', { taken: ['fuites eau troyes'] })).toEqual({ kind: 'taken', by: 'fuites eau troyes' })
  })

  it('knows a page of the site answers it already', () => {
    expect(decide('plombier')).toMatchObject({ kind: 'covered', subject: null })
  })
})

describe('withCycleBriefs', () => {
  it('adds the addresses and the searches of the pages the cycle writes, not of the others', () => {
    const skipped = briefItem('robinet', { action: { kind: 'skip', reasons: ['déjà couvert'] } })
    const knowledge = withCycleBriefs(knowledgeOf(), [briefItem('fuite eau troyes'), skipped])
    expect(knowledge.takenKeywords).toEqual(['fuite eau troyes'])
    expect(knowledge.takenPaths).toEqual(new Set(['/plombier-troyes', '/fuite-eau-troyes']))
  })
})

describe('buildPrompt', () => {
  const page = (keyword: string, overrides: Partial<PlannedPage> = {}): PlannedPage => ({ day: DAYS[0], keyword, city: 'Troyes', subject: subject(keyword), ...overrides })
  const prompt = (knowledge = knowledgeOf(), pages = [page('fuite eau troyes', { subject: subject('fuite eau troyes', { variants: ['réparation fuite'] }) })]) =>
    buildPrompt({ knowledge, pages, departments: new Map([['troyes', 'Aube']]) })

  it('gives the real search, its variants and its town, and asks for no keyword', () => {
    const text = prompt()
    expect(text).toContain('"mot_cle": "fuite eau troyes"')
    expect(text).toContain('réparation fuite')
    expect(text).toContain('"departement": "Aube"')
    expect(text).not.toContain('target_keyword')
  })

  it('shows the pages of the site as the only targets of links', () => {
    const inventory = siteWith([pageEntry(), pageEntry({ path: '/ancienne', title: 'Ancienne page', noindex: true })])
    expect(prompt(knowledgeOf({ inventory }))).toContain('- /plombier-troyes : Plombier à Troyes')
    expect(prompt(knowledgeOf({ inventory }))).not.toContain('/ancienne')
  })

  it('names no town for a national campaign', () => {
    const text = prompt(knowledgeOf({ campaign: NATIONAL, towns: [], cities: [] }), [page('logiciel plombier', { city: '' })])
    expect(text).toContain('NATIONALE')
    expect(text).not.toContain('"ville"')
  })

  it('carries the validated offer sheet, and says nothing without one', () => {
    const offer = normalizeOfferFields({ services: [{ name: 'Recherche de fuite', description: '', audience: '' }] })
    expect(prompt(knowledgeOf({ offer }))).toContain('Recherche de fuite')
    expect(prompt()).not.toContain('Recherche de fuite')
  })
})

describe('writePlanBriefs', () => {
  const pages = (...keywords: string[]) =>
    keywords.map((keyword, index): PlannedPage => ({ day: `2026-12-${24 + index}`, keyword, city: 'Troyes', subject: subject(keyword, { variants: ['une variante'] }) }))

  it('keeps the search of the subject whatever the model answers, with its volume', async () => {
    answer([{ creneau: 1, proposed_title: 'Fuite d’eau à Troyes : qui appeler ?', target_keyword: 'plombier pas cher' }])
    const [item] = await writePlanBriefs(knowledgeOf(), pages('fuite eau troyes'))
    expect(item).toMatchObject({
      target_keyword: 'fuite eau troyes',
      secondary_keywords: ['une variante'],
      proposed_title: 'Fuite d’eau à Troyes : qui appeler ?',
      subject_id: 'subject-fuite eau troyes',
      search_volume: { volume_low: 100, volume_high: 1000, volume_source: 'google_ads' },
      action: { kind: 'create', slug: { status: 'free' } },
    })
    expect(item.rationale).toMatch(/^Sujet validé : 100 à 1.000 recherches par mois/)
    expect(item).not.toHaveProperty('client_request_id')
  })

  it('gives each answer to its own page, whatever their order', async () => {
    answer([{ creneau: 2, proposed_title: 'Deux' }, { creneau: '1', proposed_title: 'Un' }, { creneau: 9, proposed_title: 'Neuf' }])
    const items = await writePlanBriefs(knowledgeOf(), pages('fuite eau troyes', 'robinet troyes'))
    expect(items.map((item) => item.proposed_title)).toEqual(['Un', 'Deux'])
  })

  it('falls back on the subject when the answer cannot be read', async () => {
    vi.mocked(generateJson).mockResolvedValue('désolé, je ne peux pas')
    const [item] = await writePlanBriefs(knowledgeOf(), pages('fuite eau troyes'))
    expect(item).toMatchObject({ proposed_title: 'Fuite eau troyes', proposed_slug: 'fuite-eau-troyes', internal_link_targets: [] })
    expect(item.outline.length).toBeGreaterThan(0)
  })

  it('a model out of reach is a breakdown, not an empty plan', async () => {
    vi.mocked(generateJson).mockRejectedValue(new Error('crédit épuisé'))
    await expect(writePlanBriefs(knowledgeOf(), pages('fuite eau troyes'))).rejects.toThrow('crédit épuisé')
  })

  it('keeps only links to pages of the site', async () => {
    answer([{ creneau: 1, internal_link_targets: ['/plombier-troyes/', '/inventee'] }])
    const [item] = await writePlanBriefs(knowledgeOf(), pages('fuite eau troyes'))
    expect(item.internal_link_targets).toEqual(['/plombier-troyes'])
  })

  it('never gives two pages the same address, nor one the site holds', async () => {
    answer([{ creneau: 1, proposed_slug: 'plombier-troyes' }, { creneau: 2, proposed_slug: 'plombier-troyes' }])
    const items = await writePlanBriefs(knowledgeOf(), pages('fuite eau troyes', 'robinet troyes'))
    const slugs = items.filter((item) => item.action?.kind === 'create').map((item) => item.proposed_slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    expect(slugs).not.toContain('plombier-troyes')
    for (const item of items) {
      if (item.action?.kind === 'skip') expect(item).toMatchObject({ proposed_slug: '', estimated_word_count: 0, action: { reasons: [expect.stringContaining('déjà prise')] } })
    }
  })

  it('asks for a dozen briefs at a time, and numbers each call from one', async () => {
    const many = pages(...Array.from({ length: 13 }, (_, index) => `sujet numero ${index} troyes`))
    const items = await writePlanBriefs(knowledgeOf(), many)
    expect(items.map((item) => item.target_keyword)).toEqual(many.map((page) => page.keyword))
    expect(generateJson).toHaveBeenCalledTimes(2)
    expect(vi.mocked(generateJson).mock.calls[1][0]).toMatchObject({ standIn: true, userPrompt: expect.stringContaining('"creneau": 1,') })
  })

  it('says it when Search Console or the site could not be read', async () => {
    const blind = { ...siteWith([]), freshness: { state: 'blind' as const, lastCrawledAt: null, ageDays: null, blindReason: 'jamais-analyse' as const } }
    const [item] = await writePlanBriefs(knowledgeOf({ inventory: blind, stats: null }), pages('fuite eau troyes'))
    expect(item.rationale).toContain('Search Console n’a pas pu être lue')
    expect(item.rationale).toContain('Les pages du site n’ont pas pu être lues')
    expect(item.action).toMatchObject({ kind: 'create', slug: { status: 'unverified' } })
  })

  it('marks the page a client asked for', async () => {
    const [item] = await writePlanBriefs(knowledgeOf(), [{ day: DAYS[0], keyword: 'salle de bain', city: 'Troyes', subject: null, requestId: 'request-1' }])
    expect(item).toMatchObject({ client_request_id: 'request-1', target_keyword: 'salle de bain', rationale: 'Demande du client : aucune recherche mesurée.' })
    expect(item).not.toHaveProperty('subject_id')
  })
})
