import { describe, expect, it } from 'vitest'
import { normalizeKeyword, type KeywordMetrics } from './planner'
import { MAX_FAMILIES, familyKey, preselect, type Candidate, type SelectionInput } from './selection'
import type { KeywordOrigin } from './seeds'
import { townsOf } from './towns'

const metrics = (keyword: string, low: number | null, high: number | null): KeywordMetrics => ({
  keyword, volumeLow: low, volumeHigh: high, trend3m: null, trendYoy: null, competition: 'low', competitionIndex: null, bidLow: null, bidHigh: null,
})

/** `volume`: a Google Ads range, 'asked' when Google was asked and has no data, undefined when it was not. */
function candidate(keyword: string, origin: KeywordOrigin = 'google_ads', volume?: [number, number] | 'asked', monthlyImpressions: number | null = null): Candidate {
  return {
    keyword, normalized: normalizeKeyword(keyword), origin, monthlyImpressions,
    metrics: volume === undefined ? null : volume === 'asked' ? metrics(keyword, null, null) : metrics(keyword, ...volume),
  }
}

const towns = townsOf(['Châlons-en-Champagne', 'Épernay'])
const run = (candidates: Candidate[], overrides: Partial<SelectionInput> = {}) =>
  preselect({ candidates, exclusions: [], ownedElsewhere: new Map(), towns, local: true, aboutTrade: (text) => /couvreur|toiture/.test(text), ...overrides })
const leads = (result: ReturnType<typeof run>) => result.kept.map((family) => family.lead.keyword)
const fate = (result: ReturnType<typeof run>) => Object.fromEntries(result.discarded.map(({ candidate: { keyword }, reason }) => [keyword, reason]))

describe('familyKey', () => {
  it('is the same for the rewordings of one search, not for another town', () => {
    expect(familyKey('prix nettoyage toiture', towns)).toBe(familyKey('nettoyage de toitures : prix', towns))
    expect(familyKey('couvreur chalons', towns)).toBe(familyKey('couvreur châlons-en-champagne', towns))
    expect(familyKey('couvreur epernay', towns)).not.toBe(familyKey('couvreur chalons', towns))
  })

  it('keeps the short words that name something, not the ones that link', () => {
    expect(familyKey('permis b', towns)).not.toBe(familyKey('permis c', towns))
    expect(familyKey('réparation tv', towns)).not.toBe(familyKey('réparation pc', towns))
    expect(familyKey('prix d’un toit', towns)).toBe(familyKey('prix du toit', towns))
  })
})

describe('preselect', () => {
  it('folds rewordings under the most searched one', () => {
    const { kept } = run([candidate('nettoyage toiture prix', 'google_ads', [10, 100]), candidate('prix nettoyage toiture', 'google_ads', [100, 1000])])
    expect(kept).toHaveLength(1)
    expect(kept[0].lead.keyword).toBe('prix nettoyage toiture')
    expect(kept[0].members).toHaveLength(2)
  })

  it('drops what Google says too little searched, but not « trade + town » for a local campaign', () => {
    const rare = [candidate('tuile faitière', 'google_ads', [0, 10]), candidate('couvreur epernay', 'google_ads', [0, 10])]
    expect(leads(run(rare))).toEqual(['couvreur epernay'])
    expect(leads(run(rare, { local: false }))).toEqual([])
    expect(fate(run(rare))).toEqual({ 'tuile faitière': 'volume' })
  })

  it('reads Search Console as a floor: seen 6 times a month is not « too little searched »', () => {
    expect(leads(run([candidate('logiciel mosquée', 'seed', undefined, 6), candidate('logiciel madrasa', 'search_console', undefined, 4)], { local: false })))
      .toEqual(['logiciel mosquée', 'logiciel madrasa'])
    expect(leads(run([candidate('agence web sens', 'search_console', [0, 10], 150)], { local: false }))).toEqual(['agence web sens'])
  })

  it('keeps the campaign’s own words unmeasured, not an idea of Google’s nor a label of the offer sheet', () => {
    const result = run([candidate('zinguerie', 'seed', 'asked'), candidate('Espace familles', 'offer'), candidate('toit de chaume', 'google_ads', 'asked')])
    expect(leads(result)).toEqual(['zinguerie'])
    expect(fate(result)).toEqual({ 'Espace familles': 'volume', 'toit de chaume': 'volume' })
  })

  it('never drops a client’s request for its volume', () => {
    expect(leads(run([candidate('toit de chaume', 'request', [0, 10])]))).toEqual(['toit de chaume'])
  })

  it('leaves what another campaign holds, whatever the wording (R3)', () => {
    const { kept, discarded } = run([candidate('châlons couvreur', 'seed', [100, 1000])], { ownedElsewhere: new Map([[familyKey('couvreur chalons', towns), 'SEO Reims']]) })
    expect(kept).toEqual([])
    expect(discarded[0]).toMatchObject({ reason: 'autre-campagne', detail: 'SEO Reims' })
  })

  it('applies the exclusions of the offer sheet as whole words, and leaves its sentences to the model', () => {
    const result = run(
      [candidate('bac acier toiture', 'google_ads', [100, 1000]), candidate('toiture zinc', 'google_ads', [100, 1000])],
      { exclusions: ['Bac acier', 'zin', 'Pas de toiture en zinc posée sans une visite préalable'] }
    )
    expect(fate(result)).toEqual({ 'bac acier toiture': 'exclu' })
    expect(leads(result)).toEqual(['toiture zinc'])
  })

  it('ranks own words, then the towns, then the trade, then the rest', () => {
    expect(leads(run([
      candidate('charpente', 'google_ads', [10_000, 100_000]), candidate('toiture', 'google_ads', [1000, 10_000]),
      candidate('couvreur epernay', 'google_ads', [10, 100]), candidate('zinguerie', 'seed'),
    ]))).toEqual(['zinguerie', 'couvreur epernay', 'toiture', 'charpente'])
  })

  it('sets aside what goes past one model call, the least searched last', () => {
    const many = Array.from({ length: MAX_FAMILIES + 5 }, (_, index) => candidate(`toiture modele${index}`, 'google_ads', [index + 100, index + 100]))
    const result = run(many)
    expect(result.kept).toHaveLength(MAX_FAMILIES)
    expect(result.discarded.map(({ reason }) => reason)).toEqual(Array(5).fill('plafond'))
    expect(result.discarded.map(({ candidate: { keyword } }) => keyword)).toContain('toiture modele0')
  })
})
