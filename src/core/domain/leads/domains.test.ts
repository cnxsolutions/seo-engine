import { describe, expect, it } from 'vitest'
import { candidateDomains, isFound, normalizeDomain } from './domains'

describe('normalizeDomain', () => {
  it('rend la forme enregistree : minuscules, sans point final', () => {
    expect(normalizeDomain('  Plomberie-Du-Lac.FR. ')).toBe('plomberie-du-lac.fr')
    expect(normalizeDomain('xn--boulangerie-crme-bnb.fr')).toBe('xn--boulangerie-crme-bnb.fr')
    expect(normalizeDomain('a.fr')).toBe('a.fr')
  })

  it('refuse ce qui n est pas un nom de domaine', () => {
    for (const raw of ['', 'fr', 'plomberie', '-plomberie.fr', 'plomberie-.fr', 'plom berie.fr', 'plomberie..fr', 'plombérie.fr', 'plomberie.f', 'plomberie.123', '<script>.fr']) {
      expect(normalizeDomain(raw), raw).toBeNull()
    }
    expect(normalizeDomain(`${'a'.repeat(64)}.fr`)).toBeNull()
    expect(normalizeDomain(`${'a'.repeat(63)}.fr`)).not.toBeNull()
  })
})

describe('candidateDomains', () => {
  it('essaie le nom colle, puis en mots, en .fr puis en .com, puis avec la ville', () => {
    expect(candidateDomains('PLOMBERIE DU LAC', 'TROYES')).toEqual([
      'plomberiedulac.fr',
      'plomberie-du-lac.fr',
      'plomberiedulac.com',
      'plomberie-du-lac.com',
      'plomberiedulac-troyes.fr',
      'plomberie-du-lac-troyes.fr',
    ])
  })

  it('retire la forme juridique, les accents, l apostrophe et l esperluette', () => {
    expect(candidateDomains("L'ATELIER D'ÉLODIE SARL", null)).toEqual([
      'latelierdelodie.fr',
      'l-atelier-d-elodie.fr',
      'latelierdelodie.com',
      'l-atelier-d-elodie.com',
    ])
    expect(candidateDomains('DUPONT & FILS', null).slice(0, 2)).toEqual(['dupontetfils.fr', 'dupont-et-fils.fr'])
    expect(candidateDomains('SŒURS MARTIN', null)[0]).toBe('soeursmartin.fr')
  })

  it('un mot seul ne double pas ses candidats', () => {
    expect(candidateDomains('ELECTROVOLT', null)).toEqual(['electrovolt.fr', 'electrovolt.com'])
  })

  it('ignore l arrondissement et le cedex, et la ville deja dans le nom', () => {
    expect(candidateDomains('CAFE LUMIERE', 'PARIS 11').slice(4)).toEqual(['cafelumiere-paris.fr', 'cafe-lumiere-paris.fr'])
    expect(candidateDomains('CAFE LUMIERE', 'LYON 3E ARRONDISSEMENT').slice(4)).toEqual(['cafelumiere-lyon.fr', 'cafe-lumiere-lyon.fr'])
    expect(candidateDomains('BOULANGERIE DE SAINT-DIZIER', 'SAINT-DIZIER')).toHaveLength(4)
  })

  it('ne propose rien pour un nom trop court ou fait seulement d une forme juridique', () => {
    expect(candidateDomains('AB', 'TROYES')).toEqual([])
    expect(candidateDomains('SAS', null)).toEqual([])
    expect(candidateDomains('  ', null)).toEqual([])
  })

  it('ne rend que des noms valides, six au plus', () => {
    const candidates = candidateDomains('LES ÉTABLISSEMENTS DU GRAND OUEST RÉNOVATION', 'SAINT-GERMAIN-EN-LAYE')
    expect(candidates.length).toBeLessThanOrEqual(6)
    for (const domain of candidates) expect(normalizeDomain(domain), domain).toBe(domain)
    // Un nom trop long pour un label (63 caracteres) perd le candidat, pas la liste.
    expect(candidateDomains('A'.repeat(70), null)).toEqual([])
  })
})

describe('isFound', () => {
  it('garde un domaine qui existe, avec ou sans site', () => {
    for (const result of ['web', 'mail', 'empty'] as const) expect(isFound(result), result).toBe(true)
    expect(isFound('absent')).toBe(false)
    expect(isFound('unknown')).toBe(false)
  })
})
