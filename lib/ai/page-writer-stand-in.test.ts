// IA-4 (01/12/2026) — the writing of a page asks for a stand-in, and the page
// says which Claude wrote it when OpenAI could not.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GenerateJsonOptions } from './provider'

const generateJson = vi.hoisted(() => vi.fn())
vi.mock('./provider', () => ({ generateJson }))

import { generateSeoPage } from './page-types'

const PAGE_JSON = JSON.stringify({
  title: 'Démoussage de toiture à Châlons-en-Champagne',
  metaDescription: 'Démoussage et traitement de toiture à Châlons-en-Champagne.',
  focusKeyword: 'démoussage toiture châlons',
  htmlContent: '<h1>Démoussage</h1><p class="reponse-directe">Réponse.</p><h2>Suite</h2><p>Texte.</p>',
})

const OPTIONS = {
  pageType: 'child' as const,
  city: 'Châlons-en-Champagne',
  department: 'Marne',
  businessType: 'Couvreur',
  businessName: 'Artisan Boisson Teddy',
  keywords: ['démoussage toiture'],
  siteUrl: 'https://artisan-boisson-teddy.fr',
  model: 'gpt-5.5',
  reservedSlug: 'demoussage-toiture-chalons-champagne',
  inventoryNeighbours: [],
  action: { kind: 'create' as const },
  inventoryFreshness: { state: 'fresh' as const, lastCrawledAt: '2026-11-30T00:00:00.000Z', ageDays: 1 },
  enableRag: false,
}

beforeEach(() => {
  generateJson.mockReset()
})

describe('generateSeoPage — la rédaction a un relais', () => {
  it('demande le relais de Claude, avec le modèle de la campagne', async () => {
    generateJson.mockResolvedValue(PAGE_JSON)
    const page = await generateSeoPage(OPTIONS)

    expect(generateJson).toHaveBeenCalledWith(expect.objectContaining({ model: 'gpt-5.5', standIn: true }))
    expect(page.standInWriter).toBeUndefined()
  })

  it('dit quel Claude a écrit la page quand OpenAI n’a pas pu', async () => {
    generateJson.mockImplementation(async (opts: GenerateJsonOptions) => {
      opts.onStandIn?.('claude-sonnet', 'no_credit')
      return PAGE_JSON
    })
    const page = await generateSeoPage(OPTIONS)

    expect(page.standInWriter).toBe('claude-sonnet')
    expect(page.title).toBe('Démoussage de toiture à Châlons-en-Champagne')
  })
})
