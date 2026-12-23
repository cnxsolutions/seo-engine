// SERP-6 (décision 37) — a page refused for what it lacks gets the missing
// sections, inserted in place, and nothing else moves.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeOfferFields } from '@/src/core/domain/offer/profile'
import type { GenerateJsonOptions } from './provider'
import { SECTIONED_FAQ, SECTIONED_HTML, filler } from '@/lib/pipeline/sections.fixture'
import { extractSections } from '@/lib/pipeline/sections'
import type { GeneratedSeoPage, PageTypeGenerateOptions } from './page-types'

const generateJson = vi.hoisted(() => vi.fn())
vi.mock('./provider', () => ({ generateJson }))

import { buildSectionRevisionPrompt, reviseMissingSections } from './section-revision'

const page = {
  title: 'Plombier à Troyes : dépannage rapide',
  focusKeyword: 'plombier Troyes',
  htmlContent: SECTIONED_HTML,
  faqItems: SECTIONED_FAQ,
  estimatedWordCount: 1500,
  questionCoverage: [
    { question: 'Combien coûte un plombier ?', heading: null, skippedBecause: null },
    { question: 'Intervenez-vous le dimanche ?', heading: 'Intervenez-vous le dimanche ?', skippedBecause: null },
  ],
} as unknown as GeneratedSeoPage

const options = {
  pageType: 'child',
  city: 'Troyes',
  department: 'Aube',
  businessType: 'plombier',
  businessName: 'Dupont Plomberie',
  keywords: ['plombier'],
  siteUrl: 'https://dupont-plomberie.fr',
  model: 'gpt-5.5',
} as unknown as PageTypeGenerateOptions

const gaps = { missingWords: 400, thinSections: ['Tarifs', 'Zone couverte'], questions: ['Combien coûte un plombier ?'] }

const added = (heading: string, level = 2): string => `<h${level}>${heading}</h${level}><p>${filler(60, 'neuf')}</p>`

describe('reviseMissingSections', () => {
  beforeEach(() => {
    generateJson.mockReset()
  })

  it('insère les sections rendues, à leur place, et le reste de la page ne bouge pas', async () => {
    generateJson.mockResolvedValue(JSON.stringify({
      sections: [
        { after: 'Tarifs', html: added('Ce qui fait varier le prix d’un plombier'), question: 1 },
        { after: 'Zone couverte', html: added('Les communes autour de Troyes', 3), question: 0 },
      ],
    }))

    const outcome = await reviseMissingSections({ page, gaps, options })
    expect(outcome.usable).toBe(true)
    if (!outcome.usable) return

    const headings = extractSections(outcome.page.htmlContent).map((section) => section.text)
    expect(headings.slice(4, 8)).toEqual(['Tarifs', 'Ce qui fait varier le prix d’un plombier', 'Zone couverte', 'Les communes autour de Troyes'])
    // Le nombre de mots annoncé est celui de la page complétée, compté.
    expect(outcome.page.estimatedWordCount).toBeGreaterThan(extractSections(SECTIONED_HTML).length)
    expect(outcome.page.htmlContent.length).toBeGreaterThan(SECTIONED_HTML.length)
    // La question traitée prend le titre de sa section ; les autres restent telles quelles.
    expect(outcome.page.questionCoverage).toEqual([
      { question: 'Combien coûte un plombier ?', heading: 'Ce qui fait varier le prix d’un plombier', skippedBecause: null },
      page.questionCoverage?.[1],
    ])
    expect(outcome.inserted.map((section) => section.placement)).toEqual(['after', 'after'])
  })

  it('même rédacteur, même modèle, et un budget de sortie à la mesure de ce qui manque', async () => {
    generateJson.mockResolvedValue(JSON.stringify({ sections: [{ after: 'Tarifs', html: added('Le déplacement') }] }))
    await reviseMissingSections({ page, gaps, options })

    const call = generateJson.mock.calls[0][0] as GenerateJsonOptions
    expect(call.model).toBe('gpt-5.5')
    expect(call.standIn).toBe(true)
    // The writer's own system prompt: the form rules, and no type since M2 (TYP-2).
    expect(call.systemPrompt).toContain('FORME DE LA PAGE')
    expect(call.systemPrompt).not.toContain('TYPE DE PAGE')
    expect(call.userPrompt).toContain(SECTIONED_HTML)
  })

  it('Claude a ajouté les sections à la place du modèle de la campagne : la page le dit', async () => {
    generateJson.mockImplementation(async (opts: GenerateJsonOptions) => {
      opts.onStandIn?.('claude-sonnet', 'no-credit' as never)
      return JSON.stringify({ sections: [{ after: 'Tarifs', html: added('Le déplacement') }] })
    })
    const outcome = await reviseMissingSections({ page, gaps, options })
    expect(outcome.usable && outcome.page.standInWriter).toBe('claude-sonnet')
  })

  // Never an exception: an unusable answer says why, and the runner rewrites the page.
  const unusable = async (cause: RegExp): Promise<void> => {
    const outcome = await reviseMissingSections({ page, gaps, options })
    expect(outcome.usable).toBe(false)
    if (!outcome.usable) expect(outcome.cause).toMatch(cause)
  }

  it('réponse inexploitable : le modèle ne répond pas', async () => {
    generateJson.mockImplementation(async () => {
      throw new Error('provider down')
    })
    await unusable(/n'a pas répondu : provider down/)
  })

  it('réponse inexploitable : du JSON invalide', async () => {
    generateJson.mockResolvedValue('{"sections": [ {"after": ')
    await unusable(/./)
  })

  it('réponse inexploitable : aucune section', async () => {
    generateJson.mockResolvedValue(JSON.stringify({ sections: [] }))
    await unusable(/aucune section proposée/)
  })

  it('réponse inexploitable : aucune section insérable', async () => {
    generateJson.mockResolvedValue(JSON.stringify({ sections: [{ after: 'Tarifs', html: '<p>Pas de titre.</p>' }] }))
    await unusable(/aucune section insérable \(ne commence pas par un titre H2 ou H3\)/)
  })
})

describe('buildSectionRevisionPrompt', () => {
  const prompt = buildSectionRevisionPrompt({ page, gaps, mainKeyword: 'plombier Troyes', city: 'Troyes', businessName: 'Dupont Plomberie' })

  it('dit ce qui manque, précisément', () => {
    expect(prompt).toContain('Il manque environ 400 mots')
    expect(prompt).toContain('de préférence sous « Tarifs » et « Zone couverte »')
    expect(prompt).toContain('  1. Combien coûte un plombier ?')
  })

  it('demande des ajouts, jamais une réécriture, et pose les règles d’une section ajoutée', () => {
    expect(prompt).toContain('Tu ne réécris pas la page')
    expect(prompt).toContain('Jamais de <h1>, jamais de lien <a>, jamais de nouvelle question de FAQ')
    expect(prompt).toContain("L'expression exacte « plombier Troyes » au plus une fois")
    expect(prompt).toContain('"question": 0')
    expect(prompt).toContain("rien d'inventé")
  })

  it('sans fiche offre, rien n’en est dit', () => {
    expect(prompt).not.toContain('FICHE OFFRE')
    expect(prompt).not.toContain('dans la fiche offre')
  })

  it('avec la fiche validee, ses faits restent permis dans les ajouts', () => {
    const withOffer = buildSectionRevisionPrompt({
      page, gaps, mainKeyword: 'plombier Troyes', city: 'Troyes', businessName: 'Dupont Plomberie',
      offer: normalizeOfferFields({ services: [{ name: 'Débouchage' }], guarantees: ['Devis gratuit'] }),
    })
    expect(withOffer).toContain('ne figure pas déjà dans la page ou dans la fiche offre')
    expect(withOffer).toContain('FICHE OFFRE VALIDEE')
    expect(withOffer).toContain('- Devis gratuit')
  })

  it('sans question à traiter, ni liste ni numéro de question', () => {
    const lengthOnly = buildSectionRevisionPrompt({ page, gaps: { ...gaps, questions: [] }, mainKeyword: 'plombier Troyes', city: 'Troyes', businessName: 'Dupont Plomberie' })
    expect(lengthOnly).not.toContain('réellement posées')
    expect(lengthOnly).not.toContain('"question"')
  })
})
