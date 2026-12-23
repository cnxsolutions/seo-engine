import { describe, expect, it } from 'vitest'
import { MAX_PLANNER_SEEDS } from './planner'
import { MAX_RESEARCH_RUNS, planRuns, researchSeeds, type SeedInput } from './seeds'

const input = (overrides: Partial<SeedInput> = {}): SeedInput => ({
  requests: [], campaignKeywords: [], businessType: '', services: [], towns: [], searchConsole: [], ...overrides,
})
const words = (groups: ReturnType<typeof researchSeeds>) => groups.map((group) => group.map((seed) => seed.keyword))

describe('researchSeeds', () => {
  it('gives a national campaign one kind of seed per search', () => {
    const groups = researchSeeds(input({
      requests: ['logiciel mosquée'], campaignKeywords: ['gestion madrasa'], services: ['Suivi des dons'], searchConsole: ['logiciel école coranique'],
    }))
    expect(groups).toEqual([
      [{ keyword: 'logiciel mosquée', origin: 'request' }, { keyword: 'gestion madrasa', origin: 'seed' }],
      [{ keyword: 'Suivi des dons', origin: 'offer' }],
      [{ keyword: 'logiciel école coranique', origin: 'search_console' }],
    ])
  })

  it('asks a local campaign for its trade in each town, and its services bare', () => {
    const groups = words(researchSeeds(input({
      campaignKeywords: ['couvreur Châlons-en-Champagne'], businessType: 'Couvreur zingueur', services: ['Démoussage de toiture'],
      towns: ['Châlons-en-Champagne', 'Épernay'],
    })))
    expect(groups[1]).toEqual(['couvreur zingueur Châlons-en-Champagne', 'couvreur Épernay', 'couvreur zingueur Épernay'])
    expect(groups[2]).toEqual(['Démoussage de toiture'])
  })

  it('never takes a sentence for a trade', () => {
    const groups = words(researchSeeds(input({ businessType: 'agence d’acquisition de leads pour artisans du bâtiment', towns: ['Troyes'], services: ['Audit'] })))
    expect(groups).toEqual([['Audit']])
  })

  it('cleans, de-duplicates across groups and bounds every search', () => {
    const many = Array.from({ length: 25 }, (_, index) => `mot ${index}`)
    const groups = researchSeeds(input({ campaignKeywords: [...many, 'mot 0'], services: ['Isolation (sarking)', 'MOT 1', 'x'.repeat(200)] }))
    expect(groups.length).toBeLessThanOrEqual(MAX_RESEARCH_RUNS)
    expect(groups.every((group) => group.length <= MAX_PLANNER_SEEDS)).toBe(true)
    expect(words(groups)[1]).toEqual(['Isolation'])
    expect(new Set(words(groups).flat()).size).toBe(words(groups).flat().length)
  })

  it('has nothing to ask without a word', () => {
    expect(researchSeeds(input())).toEqual([])
  })
})

describe('planRuns', () => {
  const groups = researchSeeds(input({ campaignKeywords: ['couvreur', 'toiture'], services: ['Zinguerie'] }))

  it('reads back what a recent search answered and asks only the rest', () => {
    expect(planRuns(groups, [{ id: 'r1', seeds: ['Couvreur', 'autre'] }, { id: 'r2', seeds: ['plombier'] }])).toEqual({
      reuse: ['r1'],
      ask: [['toiture'], ['Zinguerie']],
    })
  })

  it('does not count twice a seed two searches answered', () => {
    expect(planRuns(groups, [{ id: 'r1', seeds: ['couvreur', 'toiture', 'zinguerie'] }, { id: 'r2', seeds: ['couvreur'] }])).toEqual({ reuse: ['r1'], ask: [] })
  })
})
