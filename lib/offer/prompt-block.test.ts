import { describe, expect, it } from 'vitest'
import { normalizeOfferFields } from '@/src/core/domain/offer/profile'
import { buildOfferPlannerBlock, buildOfferWriterBlock } from './prompt-block'

const offer = normalizeOfferFields({
  services: [
    { name: 'Réfection de toiture', description: 'Dépose et repose de tuiles', audience: 'particuliers' },
    { name: 'Zinguerie' },
  ],
  areas: ['Châlons-en-Champagne', 'Saint-Memmie'],
  approach: 'Visite gratuite, devis écrit, chantier suivi par le même chef d’équipe.',
  guarantees: ['Garantie décennale'],
  proofs: ['Entreprise fondée en 2009'],
  exclusions: ['Plomberie'],
})

describe('buildOfferWriterBlock', () => {
  it('ne dit rien sans fiche validee : le prompt reste celui d avant M1', () => {
    expect(buildOfferWriterBlock(null)).toBe('')
  })

  it('donne au redacteur chaque fait de la fiche, et la fiche comme seule source', () => {
    const block = buildOfferWriterBlock(offer)
    expect(block).toContain('seule source de faits sur l\'entreprise')
    expect(block).toContain('- Réfection de toiture : Dépose et repose de tuiles (pour : particuliers)')
    expect(block).toContain('- Zinguerie')
    expect(block).toContain('- Châlons-en-Champagne')
    expect(block).toContain('chantier suivi par le même chef d’équipe')
    expect(block).toContain('- Garantie décennale')
    expect(block).toContain('- Entreprise fondée en 2009')
    expect(block).toContain('- Plomberie')
    expect(block).toMatch(/n'affirmes QUE ce qui figure dans cette fiche/)
  })

  it('interdit tout prix par defaut', () => {
    expect(buildOfferWriterBlock(offer)).toMatch(/n'en cite JAMAIS aucun/)
  })

  it('n autorise que les fourchettes de la fiche quand elle en donne', () => {
    const block = buildOfferWriterBlock({ ...offer, pricingPolicy: 'ranges', priceRanges: ['Démoussage : 15 à 25 € le m²'] })
    expect(block).toContain('seules ces fourchettes peuvent etre citees')
    expect(block).toContain('- Démoussage : 15 à 25 € le m²')
    expect(block).not.toMatch(/n'en cite JAMAIS aucun/)
  })

  it('dit qu une rubrique vide est vide, au lieu de la laisser deviner', () => {
    const block = buildOfferWriterBlock({ ...offer, guarantees: [], proofs: [], approach: '' })
    expect(block).toMatch(/Garanties :\n- aucune fournie/)
    expect(block).toMatch(/Preuves[^\n]*:\n- aucune fournie/)
    expect(block).toMatch(/Facon de travailler :\n- non precisee/)
  })
})

describe('buildOfferPlannerBlock', () => {
  it('ne dit rien sans fiche validee', () => {
    expect(buildOfferPlannerBlock(null)).toBe('')
  })

  it('donne au planificateur ce qui choisit un sujet, pas les preuves', () => {
    const block = buildOfferPlannerBlock(offer)
    expect(block).toContain('Services : Réfection de toiture (pour : particuliers) ; Zinguerie')
    expect(block).toContain('Zones servies : Châlons-en-Champagne, Saint-Memmie')
    expect(block).toContain('Ne fait pas : Plomberie')
    expect(block).toMatch(/Chaque brief sert un service de cette liste/)
    expect(block).not.toContain('2009')
  })
})
