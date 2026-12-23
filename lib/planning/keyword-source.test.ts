import { describe, expect, it } from 'vitest'
import type { GscPlanningSignals } from '@/lib/google/performance'
import type { SerpEvidence } from '@/lib/serp/types'
import {
  keywordSourceNote,
  keywordSourceOf,
  realQueriesOf,
  unsourcedKeywordReason,
  type RealQuery,
} from './keyword-source'

const CITIES = ['Troyes', 'Sainte-Savine', 'Aube']

const signals = {
  available: true,
  windowStart: '2026-09-01',
  windowEnd: '2026-11-30',
  strikingDistance: [],
  lowCtrPages: [],
  deadPages: [],
  cannibalized: [],
  blockedQueries: [],
  emergingQueries: [{ query: 'recherche de fuite troyes', impressions: 40, position: 31, pageUrl: 'https://exemple.test/' }],
} satisfies GscPlanningSignals

const serp = { relatedSearches: ['plombier troyes pas cher', 'Plombier Troyes urgence'] } as SerpEvidence

describe('realQueriesOf', () => {
  it('gathers the suggestions, the related searches and the Search Console queries', () => {
    const queries = realQueriesOf({
      suggestions: [{ query: 'plombier troyes', google: ['plombier troyes urgence'], bing: ['plombier troyes avis'], fetchedAt: '2026-12-01' }],
      serpEvidence: [serp],
      signals,
    })
    expect(queries).toEqual([
      { query: 'plombier troyes urgence', source: 'suggestion' },
      { query: 'plombier troyes avis', source: 'suggestion' },
      { query: 'plombier troyes pas cher', source: 'recherche-associee' },
      // « Plombier Troyes urgence » is the same query as the suggestion: kept once, under its first source.
      { query: 'recherche de fuite troyes', source: 'search-console' },
    ])
  })

  it('is empty when nothing was read', () => {
    expect(realQueriesOf({ suggestions: [], serpEvidence: [], signals: null })).toEqual([])
  })
})

describe('keywordSourceOf', () => {
  const queries: RealQuery[] = [
    { query: 'plombier troyes urgence', source: 'suggestion' },
    { query: 'recherche de fuite troyes', source: 'search-console' },
  ]
  const ask = (keyword: string, extra: Partial<Parameters<typeof keywordSourceOf>[0]> = {}) =>
    keywordSourceOf({ keyword, fromClientRequest: false, realSeed: null, queries, cityNames: CITIES, ...extra })

  it('finds the real query a keyword takes up, case, accents and word order aside', () => {
    expect(ask('Plombier urgence Troyes')).toEqual({ query: 'plombier troyes urgence', source: 'suggestion' })
    expect(ask('recherche de fuites troyes')?.source).toBe('search-console')
  })

  it('refuses a keyword nobody typed', () => {
    expect(ask('plombier troyes urgence nuit week-end pas cher')).toBeNull()
    expect(ask('installation chauffe-eau thermodynamique troyes')).toBeNull()
  })

  it('never takes a query of another town for this one', () => {
    expect(ask('plombier sainte-savine urgence')).toBeNull()
  })

  it("takes a client's request as its own source", () => {
    expect(ask('adoucisseur d eau troyes', { fromClientRequest: true })).toEqual({ query: 'adoucisseur d eau troyes', source: 'demande' })
  })

  it('counts a seed already taken from a real query (L13), as long as the model kept it', () => {
    expect(ask('debouchage evier troyes', { realSeed: 'debouchage evier' })?.source).toBe('graine-reelle')
    expect(ask('entretien chaudiere troyes', { realSeed: 'debouchage evier' })).toBeNull()
  })
})

describe('what the plan says', () => {
  it('names the keyword it dropped and the sources it looked in', () => {
    const reason = unsourcedKeywordReason('plombier troyes nuit')
    expect(reason).toContain('« plombier troyes nuit »')
    expect(reason).toContain('ni requête Search Console, ni demande du client')
  })

  it('names the source of a kept keyword', () => {
    expect(keywordSourceNote({ query: 'recherche de fuite troyes', source: 'search-console' })).toBe(
      'Mot-clé avéré : requête Search Console « recherche de fuite troyes ».'
    )
  })
})
