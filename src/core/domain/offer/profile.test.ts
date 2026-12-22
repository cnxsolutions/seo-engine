import { describe, expect, it } from 'vitest'
import {
  EMPTY_OFFER,
  OFFER_LIMITS,
  fromOfferRow,
  isEmptyOffer,
  normalizeOfferFields,
  toOfferColumns,
  toOfferLines,
  validationProblems,
} from './profile'

describe('toOfferLines', () => {
  it('lit un texte d une entree par ligne, sans puce, sans doublon ni ligne vide', () => {
    expect(toOfferLines('- Devis gratuit\n\n• Garantie décennale\n  devis GRATUIT  \n1. Intervention sous 48 h')).toEqual([
      'Devis gratuit',
      'Garantie décennale',
      'Intervention sous 48 h',
    ])
  })

  it('lit un tableau et ignore ce qui n est pas du texte', () => {
    expect(toOfferLines(['Troyes', 42, null, ' Reims '])).toEqual(['Troyes', 'Reims'])
  })

  it('borne le nombre de lignes et leur longueur', () => {
    const lines = toOfferLines(Array.from({ length: 40 }, (_, i) => `ligne ${i} ${'x'.repeat(300)}`))
    expect(lines).toHaveLength(OFFER_LIMITS.lines)
    expect(lines.every((line) => line.length <= OFFER_LIMITS.line)).toBe(true)
  })
})

describe('normalizeOfferFields', () => {
  it('rend une fiche vide pour une entree illisible', () => {
    expect(normalizeOfferFields(null)).toEqual(EMPTY_OFFER)
    expect(normalizeOfferFields('fiche')).toEqual(EMPTY_OFFER)
    expect(normalizeOfferFields([1, 2])).toEqual(EMPTY_OFFER)
  })

  it('ecarte les services sans nom et les doublons de nom', () => {
    const fields = normalizeOfferFields({
      services: [
        { name: ' Réfection de toiture ', description: 'Dépose et pose  de tuiles.', audience: 'particuliers' },
        { name: '', description: 'sans nom' },
        { name: 'réfection DE toiture', description: 'doublon' },
        'texte',
        { name: 'Zinguerie' },
      ],
    })
    expect(fields.services).toEqual([
      { name: 'Réfection de toiture', description: 'Dépose et pose de tuiles.', audience: 'particuliers' },
      { name: 'Zinguerie', description: '', audience: '' },
    ])
  })

  it('borne le nombre de services', () => {
    const services = Array.from({ length: 30 }, (_, i) => ({ name: `Service ${i}` }))
    expect(normalizeOfferFields({ services }).services).toHaveLength(OFFER_LIMITS.services)
  })

  it('garde les paragraphes de la facon de travailler et la coupe a son plafond', () => {
    const fields = normalizeOfferFields({ approach: 'Visite   sur place.\n\n\n\nDevis écrit.' })
    expect(fields.approach).toBe('Visite sur place.\n\nDevis écrit.')
    expect(normalizeOfferFields({ approach: 'a'.repeat(5000) }).approach).toHaveLength(OFFER_LIMITS.approach)
  })

  it('ne connait que deux politiques de prix, « jamais » par defaut', () => {
    expect(normalizeOfferFields({ pricingPolicy: 'gratuit' }).pricingPolicy).toBe('never')
    expect(normalizeOfferFields({ pricingPolicy: 'ranges' }).pricingPolicy).toBe('ranges')
  })

  it('oublie les fourchettes quand la politique interdit les prix', () => {
    const fields = normalizeOfferFields({ pricingPolicy: 'never', priceRanges: ['Site vitrine : 990 €'] })
    expect(fields.priceRanges).toEqual([])
  })
})

describe('validationProblems', () => {
  it('exige au moins un service pour valider', () => {
    expect(validationProblems(EMPTY_OFFER)).toEqual(['Indiquez au moins un service : c’est ce que les pages vont présenter.'])
  })

  it('exige une fourchette quand les fourchettes sont autorisees', () => {
    const fields = normalizeOfferFields({ services: [{ name: 'Audit SEO' }], pricingPolicy: 'ranges', priceRanges: [] })
    expect(validationProblems(fields)).toHaveLength(1)
    expect(validationProblems(fields)[0]).toMatch(/fourchette/)
  })

  it('accepte une fiche qui dit ce que l entreprise vend', () => {
    expect(validationProblems(normalizeOfferFields({ services: [{ name: 'Audit SEO' }] }))).toEqual([])
  })
})

describe('isEmptyOffer', () => {
  it('reconnait une fiche qui ne dit rien, et une seule ligne suffit a la remplir', () => {
    expect(isEmptyOffer(EMPTY_OFFER)).toBe(true)
    expect(isEmptyOffer(normalizeOfferFields({ exclusions: ['Vente de matériaux'] }))).toBe(false)
  })
})

describe('ligne de base', () => {
  it('fait l aller-retour colonnes → fiche sans perte', () => {
    const fields = normalizeOfferFields({
      services: [{ name: 'Couverture', description: 'Tuiles et ardoises', audience: 'particuliers' }],
      areas: ['Châlons-en-Champagne'],
      approach: 'Visite, devis, chantier.',
      guarantees: ['Garantie décennale'],
      proofs: ['Fondée en 2009'],
      pricingPolicy: 'ranges',
      priceRanges: ['Démoussage : 15 à 25 € le m²'],
      exclusions: ['Plomberie'],
    })
    const dto = fromOfferRow({
      campaign_id: 'c1',
      ...toOfferColumns(fields),
      validated_at: '2026-12-23T10:00:00Z',
      updated_at: '2026-12-23T10:00:00Z',
    })
    expect(dto.fields).toEqual(fields)
    expect(dto.validatedAt).toBe('2026-12-23T10:00:00Z')
  })

  it('relit une ligne ecrite a la main avec les memes bornes', () => {
    const dto = fromOfferRow({
      campaign_id: 'c1',
      services: 'pas un tableau',
      areas: null,
      approach: null,
      guarantees: ['  ', 'Devis gratuit'],
      proofs: null,
      pricing_policy: 'autre',
      price_ranges: ['10 €'],
      exclusions: null,
      validated_at: null,
      updated_at: '2026-12-23T10:00:00Z',
    })
    expect(dto.fields).toEqual({ ...EMPTY_OFFER, guarantees: ['Devis gratuit'] })
  })
})
