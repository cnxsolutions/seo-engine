import { describe, expect, it } from 'vitest'
import type { SiteInventory } from '@/src/core/domain/existing/inventory'
import { normalizeKeyword, type KeywordMetrics } from '@/src/core/domain/keywords/planner'
import type { SearchIntent } from '@/src/core/domain/keywords/score'
import type { Candidate, Family, Selection } from '@/src/core/domain/keywords/selection'
import { townsOf } from '@/src/core/domain/keywords/towns'
import type { Grouping, RawGroup } from './grouping'
import { buildSubjects, type SubjectContext } from './subjects'

const candidate = (keyword: string, volume: [number, number] | null = [10, 100]): Candidate => ({
  keyword, normalized: normalizeKeyword(keyword), origin: 'google_ads', monthlyImpressions: null,
  metrics: volume && ({ keyword, volumeLow: volume[0], volumeHigh: volume[1], competition: 'high', bidHigh: 5 } as KeywordMetrics),
})
const family = (...members: Candidate[]): Family => ({ lead: members[0], members })
const group = (families: Family[], intent: SearchIntent = 'local', parent: RawGroup | null = null): RawGroup => ({ families, intent, parent })

const context: SubjectContext = {
  towns: townsOf(['Châlons-en-Champagne', 'Reims']), local: true, decided: [], stats: [], brand: 'BT',
  inventory: { siteId: 's', entries: [], takenPaths: new Set(), freshness: { state: 'fresh' }, crawledCount: 0, publishedCount: 0, truncated: false } as unknown as SiteInventory,
}
const build = (groups: RawGroup[], overrides: Partial<SubjectContext> = {}, extra: Partial<Grouping> = {}, discarded: Selection['discarded'] = []) =>
  buildSubjects({ kept: groups.flatMap((item) => item.families), discarded }, { groups, discarded: [], ...extra }, { ...context, ...overrides })
const variants = (payload: ReturnType<typeof build>, key: string) => payload.keywords.filter((row) => row.subject_key === key).map((row) => row.keyword)

describe('buildSubjects', () => {
  it('never puts two towns on one page', () => {
    const payload = build([group([family(candidate('couvreur chalons')), family(candidate('couvreur reims', [100, 1000]))])])
    expect(payload.subjects.map((subject) => subject.main_keyword).sort()).toEqual(['couvreur chalons', 'couvreur reims'])
  })

  it('gives the search without a town to the main town, without crediting it with all of France', () => {
    const payload = build([group([family(candidate('couvreur', [10_000, 100_000]))]), group([family(candidate('couvreur chalons', [100, 1000]))])])
    expect(payload.subjects).toHaveLength(1)
    expect(payload.subjects[0]).toMatchObject({ main_keyword: 'couvreur chalons', volume_high: 1000 })
    expect(variants(payload, 'couvreur chalons')).toEqual(['couvreur chalons', 'couvreur'])
  })

  it('joins a nationwide group to the main town as soon as they share one search', () => {
    const payload = build([
      group([family(candidate('démousser toit', [1000, 10_000])), family(candidate('démoussage toiture'))]),
      group([family(candidate('nettoyage toiture chalons')), family(candidate('démoussage toiture chalons', [0, 10]))]),
    ])
    expect(payload.subjects.map((subject) => subject.main_keyword)).toEqual(['nettoyage toiture chalons'])
  })

  it('keeps them apart for a national campaign', () => {
    expect(build([group([family(candidate('couvreur'))]), group([family(candidate('couvreur chalons'))])], { local: false }).subjects).toHaveLength(2)
  })

  it('is one subject when two groups name the same search', () => {
    expect(build([group([family(candidate('zinguerie toiture'))]), group([family(candidate('toiture zinguerie', [100, 1000]))])]).subjects).toHaveLength(1)
  })

  it('never joins two searches that a short word tells apart', () => {
    expect(build([group([family(candidate('permis b'))]), group([family(candidate('permis c'))])]).subjects).toHaveLength(2)
  })

  it('keeps a decided subject under its name, even found under another wording', () => {
    const decided = [{ mainKeyword: 'Couvreur Châlons', key: 'couvreur chalons', keywords: ['couvreur chalons', 'artisan toiture chalons'] }]
    const payload = build([group([family(candidate('artisan toiture chalons', [100, 1000]))])], { decided })
    expect(payload.subjects[0]).toMatchObject({ key: 'couvreur chalons', main_keyword: 'Couvreur Châlons', volume_high: 1000 })
  })

  it('hangs a subject from its parent, one level only', () => {
    const root = group([family(candidate('toiture'))])
    const middle = group([family(candidate('zinguerie'))], 'local', root)
    const leaf = group([family(candidate('gouttière'))], 'local', middle)
    const parents = Object.fromEntries(build([root, middle, leaf]).subjects.map((subject) => [subject.key, subject.parent_key]))
    expect(parents).toEqual({ toiture: null, zinguerie: 'toiture', gouttiere: null })
  })

  it('marks a subject a page already carries, and its keywords with it', () => {
    const payload = build([group([family(candidate('couvreur chalons'))])], {
      stats: [{ query: 'couvreur chalons', pageUrl: 'https://x.fr/couvreur', position: 4, impressions: 300, clicks: 9, ctr: 0.03 }],
    })
    expect(payload.subjects[0]).toMatchObject({ status: 'covered', covered_by: '/couvreur' })
    expect(payload.keywords[0].status).toBe('covered')
  })

  it('stores every keyword set aside with its reason, and only counts the ones too little searched or past the cap', () => {
    const aside = candidate('leroy merlin')
    const payload = build([group([family(candidate('couvreur'))])], {}, { discarded: [{ family: family(aside), reason: 'marque' }] }, [
      { candidate: candidate('chaume'), reason: 'volume', detail: null },
      { candidate: candidate('bac acier'), reason: 'exclu', detail: 'bac acier' },
    ])
    expect(payload.keywords.filter((row) => row.status === 'discarded').map((row) => [row.keyword, row.reason, row.detail])).toEqual([
      ['bac acier', 'exclu', 'bac acier'], ['leroy merlin', 'marque', null],
    ])
    expect(payload.summary.discarded).toEqual({ volume: 1, exclu: 1, marque: 1 })
  })
})
