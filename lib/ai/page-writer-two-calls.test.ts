// TYP-4 (M2) — a page is written in two calls: the body, then the title and the
// meta description, from the page. The schemas are built by the code.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GenerateJsonOptions } from './provider'

const generateJson = vi.hoisted(() => vi.fn())
vi.mock('./provider', () => ({ generateJson }))

import { METADATA_SYSTEM_PROMPT, generateSeoPage } from './page-types'

const BODY_JSON = JSON.stringify({
  htmlContent: '<h1>Démoussage de toiture à Châlons-en-Champagne</h1><p class="reponse-directe">Un démoussage retire mousses et lichens.</p>'
    + '<h2>Quand démousser ?</h2><p>Texte.</p><h2>Comment se passe un chantier ?</h2><p>Texte.</p>',
  directAnswer: 'Un démoussage retire mousses et lichens.',
  faqItems: [{ q: 'Faut-il démousser chaque année ?', a: 'Non, tous les cinq à dix ans.' }],
})

const METADATA_JSON = JSON.stringify({
  title: 'Démoussage de toiture à Châlons-en-Champagne : quand et comment',
  metaDescription: 'Quand démousser une toiture à Châlons-en-Champagne, comment se passe le chantier et ce qu’il faut vérifier avant.',
  secondaryKeywords: ['démoussage toit', 'traitement anti-mousse'],
})

const OPTIONS = {
  pageType: 'child' as const,
  city: 'Châlons-en-Champagne',
  department: 'Marne',
  businessType: 'Couvreur',
  businessName: 'Toitures Exemple',
  keywords: ['démoussage toiture'],
  siteUrl: 'https://toitures-exemple.test',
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

describe('generateSeoPage — deux appels', () => {
  it('ecrit la page, puis son title et sa meta description a partir de la page', async () => {
    generateJson.mockResolvedValueOnce(BODY_JSON).mockResolvedValueOnce(METADATA_JSON)
    const page = await generateSeoPage(OPTIONS)

    expect(generateJson).toHaveBeenCalledTimes(2)
    const metadataCall = generateJson.mock.calls[1][0] as GenerateJsonOptions
    expect(metadataCall.systemPrompt).toBe(METADATA_SYSTEM_PROMPT)
    expect(metadataCall.model).toBe('gpt-5.5')
    expect(metadataCall.standIn).toBe(true)
    expect(metadataCall.userPrompt).toContain('- H1 : Démoussage de toiture à Châlons-en-Champagne')
    expect(metadataCall.userPrompt).toContain('Quand démousser ? | Comment se passe un chantier ?')
    expect(metadataCall.userPrompt).toContain('- Reponse directe : Un démoussage retire mousses et lichens.')

    expect(page.title).toBe('Démoussage de toiture à Châlons-en-Champagne : quand et comment')
    expect(page.metaDescription).toContain('comment se passe le chantier')
    expect(page.htmlContent).toContain('<h2>Quand démousser ?</h2>')
    expect(JSON.parse(page.schemaFaqPage ?? "").mainEntity[0].name).toBe('Faut-il démousser chaque année ?')
    expect(JSON.parse(page.schemaArticle ?? "").headline).toBe(page.title)
  })

  it('garde la page quand le second appel echoue, et signale le title et la meta manquants', async () => {
    generateJson.mockResolvedValueOnce(BODY_JSON).mockRejectedValueOnce(new Error('timeout'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const page = await generateSeoPage(OPTIONS)

    expect(page.htmlContent).toContain('Quand démousser ?')
    expect(page.anomalies.map((anomaly) => anomaly.field)).toEqual(expect.arrayContaining(['title', 'metaDescription']))
    expect(warn).toHaveBeenCalledWith('[generateSeoPage] metadata call failed:', 'timeout')
    warn.mockRestore()
  })

  it('ne renvoie au second appel que les refus qui le concernent', async () => {
    generateJson.mockResolvedValueOnce(BODY_JSON).mockResolvedValueOnce(METADATA_JSON)
    await generateSeoPage({
      ...OPTIONS,
      revisionFeedback: ['TITLE_LENGTH: title de 82 caracteres', 'FAQ_MINIMUM: 1 question de FAQ'],
    })
    const metadataPrompt = (generateJson.mock.calls[1][0] as GenerateJsonOptions).userPrompt
    expect(metadataPrompt).toContain('TITLE_LENGTH')
    expect(metadataPrompt).not.toContain('FAQ_MINIMUM')
  })
})
