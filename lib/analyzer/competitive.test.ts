// L9 — an analysis the AI did not write says so, instead of passing raw title
// words off as the gaps of the site (30/11, OpenAI without credit).

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CrawledPage, CrawlResult } from './crawler'

const generateJson = vi.hoisted(() => vi.fn())
vi.mock('@/lib/ai/provider', () => ({ generateJson }))
vi.mock('./crawler', () => ({
  crawlWebsite: vi.fn(async ({ siteUrl }: { siteUrl: string }) => ({
    siteUrl,
    totalPages: 1,
    pages: [page(`${siteUrl}/`, ['logiciel madrasa', 'gestion des inscriptions'])],
  })),
}))

import { analyzeCompetitors } from './competitive'

function page(url: string, keywords: string[]): CrawledPage {
  return {
    url, title: '', h1: '', h2s: [], keywords, wordCount: 600, metaDescription: '',
    hasFaq: false, hasSchema: false, hasLocalBusiness: false, internalLinks: [], geoSignals: [],
  } as unknown as CrawledPage
}

const SITE: CrawlResult = { siteUrl: 'https://madrasapp.com', totalPages: 1, pages: [page('https://madrasapp.com/', ['logiciel mosquée'])] } as unknown as CrawlResult

afterEach(() => {
  vi.restoreAllMocks()
  generateJson.mockReset()
})

describe('analyzeCompetitors — la source de l’analyse des écarts', () => {
  it('écrite par l’IA : source « model »', async () => {
    generateJson.mockResolvedValue(JSON.stringify({ missingKeywords: ['logiciel école coranique'], suggestedAngles: [] }))
    const result = await analyzeCompetitors({ siteCrawl: SITE, competitorUrls: ['https://darseo.fr'] })
    expect(result.gapAnalysis).toMatchObject({ source: 'model', missingKeywords: ['logiciel école coranique'] })
    expect(generateJson).toHaveBeenCalledWith(expect.objectContaining({ standIn: true }))
  })

  it('l’IA n’a pas répondu : analyse simplifiée, dite comme telle, avec sa cause', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    generateJson.mockRejectedValue(new Error('OpenAI ne répond pas (crédit épuisé) et aucune clé Anthropic ne peut prendre le relais'))
    const result = await analyzeCompetitors({ siteCrawl: SITE, competitorUrls: ['https://darseo.fr'] })
    expect(result.gapAnalysis).toMatchObject({
      source: 'fallback',
      fallbackReason: expect.stringContaining('crédit épuisé'),
      missingKeywords: ['logiciel madrasa', 'gestion des inscriptions'],
    })
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('analyse simplifiée'))
  })
})
