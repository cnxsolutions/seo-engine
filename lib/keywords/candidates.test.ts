import { describe, expect, it } from 'vitest'
import type { QueryPageStat } from '@/lib/google/performance'
import type { KeywordMetrics } from '@/src/core/domain/keywords/planner'
import { collectCandidates, siteQueries, tradeTest } from './candidates'

const stat = (query: string, impressions: number, pageUrl = 'https://x.fr/'): QueryPageStat => ({ query, impressions, pageUrl, clicks: 0, position: 12, ctr: 0 })
const site = { name: 'Rénovation BT', url: 'https://renovation-bt.fr' }

describe('siteQueries', () => {
  it('keeps the trade’s real queries, most shown first, per month', () => {
    expect(siteQueries([stat('couvreur marne', 30), stat('couvreur chalons', 90), stat('recette crêpes', 300)], site, tradeTest(new Set(['couvreur'])))).toEqual([
      { query: 'couvreur chalons', monthlyImpressions: 30 },
      { query: 'couvreur marne', monthlyImpressions: 10 },
    ])
  })

  it('counts one search once when two pages answer it', () => {
    expect(siteQueries([stat('couvreur', 60, 'https://x.fr/a'), stat('couvreur', 90, 'https://x.fr/b')], site, () => true)).toEqual([{ query: 'couvreur', monthlyImpressions: 30 }])
  })

  it('leaves out accidents, pasted sentences, the brand and the names of other sites', () => {
    const queries = [stat('couvreur', 9), stat('je cherche un couvreur pas trop cher pour ma maison', 90), stat('renovation bt', 90), stat('laminutechantier.fr artisan chantiers', 90)]
    expect(siteQueries(queries, site, () => true)).toEqual([])
  })
})

describe('collectCandidates', () => {
  it('holds each keyword once, under its most telling origin, with its figures', () => {
    const epernay = { keyword: 'couvreur Épernay', volumeLow: 100, volumeHigh: 1000 } as KeywordMetrics
    const candidates = collectCandidates({
      seeds: [{ keyword: 'Couvreur', origin: 'seed' }],
      queries: [{ query: 'couvreur', monthlyImpressions: 40 }, { query: 'zinguerie', monthlyImpressions: 5 }],
      suggestions: ['zinguerie', 'zinguerie prix'],
      ideas: ['couvreur epernay', 'couvreur'],
      metrics: new Map([['couvreur epernay', epernay]]),
    })
    expect(candidates.map(({ keyword, origin, monthlyImpressions }) => [keyword, origin, monthlyImpressions])).toEqual([
      ['Couvreur', 'seed', 40], ['zinguerie', 'search_console', 5], ['zinguerie prix', 'suggestion', null], ['couvreur Épernay', 'google_ads', null],
    ])
    expect(candidates[3].metrics).toBe(epernay)
  })
})
