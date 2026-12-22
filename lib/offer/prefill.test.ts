import { describe, expect, it } from 'vitest'
import { buildPrefillPrompt, readPrefillAnswer, type PrefillCampaign } from './prefill'

const campaign: PrefillCampaign = {
  business_name: 'Toitures Martin',
  business_type: 'couvreur',
  keywords: ['couvreur', 'réfection toiture'],
  communes: ['Châlons-en-Champagne', 'Saint-Memmie'],
  site: { url: 'https://toitures-martin.fr' },
}

describe('buildPrefillPrompt', () => {
  it('donne la campagne, les pages lues, et l ordre de recopier sans deduire', () => {
    const prompt = buildPrefillPrompt({
      campaign,
      pages: [{
        path: '/',
        title: 'Toitures Martin, couvreur',
        h1: 'Couvreur à Châlons',
        metaDescription: '',
        headings: ['Nos services', 'Nos garanties'],
        excerpt: 'Entreprise familiale depuis 2009.',
      }],
      gbpServices: ['Couvreur'],
    })
    expect(prompt).toContain('- Activite de la campagne : couvreur')
    expect(prompt).toContain('- Zone de la campagne : Châlons-en-Champagne, Saint-Memmie')
    expect(prompt).toContain('- Categories Google Business Profile : Couvreur')
    expect(prompt).toContain('### /')
    expect(prompt).toContain('Intertitres : Nos services | Nos garanties')
    expect(prompt).toContain('Texte : Entreprise familiale depuis 2009.')
    expect(prompt).toMatch(/Tu recopies, tu ne deduis pas/)
    expect(prompt).toMatch(/Seulement ce qui releve de l'activite de la campagne/)
  })

  it('dit « toute la France » pour une campagne nationale', () => {
    const prompt = buildPrefillPrompt({ campaign: { ...campaign, communes: [] }, pages: [], gbpServices: [] })
    expect(prompt).toContain('- Zone de la campagne : toute la France')
    expect(prompt).not.toContain('Categories Google Business Profile')
  })
})

describe('readPrefillAnswer', () => {
  it('ramene la reponse du modele a une fiche bornee', () => {
    const fields = readPrefillAnswer(JSON.stringify({
      services: [{ name: 'Réfection de toiture', description: 'Tuiles et ardoises', audience: 'particuliers' }, { description: 'sans nom' }],
      areas: ['Marne'],
      approach: 'Visite, devis, chantier.',
      guarantees: ['Garantie décennale'],
      proofs: ['Depuis 2009'],
      pricing_policy: 'never',
      price_ranges: ['inventé'],
      exclusions: [],
    }), campaign)
    expect(fields.services).toEqual([{ name: 'Réfection de toiture', description: 'Tuiles et ardoises', audience: 'particuliers' }])
    expect(fields.areas).toEqual(['Marne'])
    expect(fields.priceRanges).toEqual([])
    expect(fields.proofs).toEqual(['Depuis 2009'])
  })

  it('retombe sur la zone de la campagne quand le site n en dit rien', () => {
    expect(readPrefillAnswer('{"services": []}', campaign).areas).toEqual(['Châlons-en-Champagne', 'Saint-Memmie'])
    expect(readPrefillAnswer('{"services": []}', { ...campaign, communes: ['tous'] }).areas).toEqual(['France entière'])
  })

  it('lit une reponse entouree de balises de code', () => {
    const fields = readPrefillAnswer('```json\n{"services":[{"name":"Zinguerie"}],"pricing_policy":"ranges","price_ranges":["Gouttière : 40 € le mètre"]}\n```', campaign)
    expect(fields.services[0].name).toBe('Zinguerie')
    expect(fields.priceRanges).toEqual(['Gouttière : 40 € le mètre'])
  })
})
