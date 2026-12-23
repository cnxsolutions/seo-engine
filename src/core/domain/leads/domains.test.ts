import { describe, expect, it } from 'vitest'
import { addressAppearsIn, candidateDomains, isFound, normalizeDomain } from './domains'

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

describe('addressAppearsIn — le siege de l entreprise sur son site (R5)', () => {
  const at = (street: string | null, postalCode: string | null = '10000', city: string | null = 'TROYES') => ({ street, postalCode, city })

  it.each([
    ['12 AVENUE PASTEUR', '12 avenue Pasteur, 10000 Troyes'],
    ['12 AVENUE PASTEUR', 'Siège social : 12, av. Pasteur – Bâtiment B, 2e étage – 10000 TROYES'],
    ['12 AVENUE PASTEUR', '12 avenue Pasteur à Troyes'],
    ['12 AVENUE PASTEUR', '12 avenue Pasteur, 10001 Troyes'],
    ['12 B RUE DE L EGLISE', '12bis rue de l’Église 10000 Troyes'],
    ['12 T RUE DU MOULIN', '12 ter, rue du Moulin, 10000 Troyes'],
    ['12 B RUE DU MOULIN', '12B rue du Moulin, 10000 Troyes'],
    ['60 RUE FRANCOIS IER', '60 rue François 1er, 10000 Troyes'],
    ['3 BOULEVARD DU GENERAL DE GAULLE', '3 bd Général-de-Gaulle 10000 Troyes'],
    ['LIEU DIT LA VILLE HAUTE', 'La Ville Haute, 10000 Troyes'],
    ['5 PLACE SAINT PIERRE', '5 pl. St-Pierre, 10000 Troyes'],
  ])('reconnait %s dans « %s »', (street, text) => {
    expect(addressAppearsIn(text, at(street))).toBe(true)
  })

  it.each([
    ['un autre numero', '14 avenue Pasteur, 10000 Troyes'],
    ['un numero qui finit pareil', '112 avenue Pasteur, 10000 Troyes'],
    ['un bis de plus', '12 bis avenue Pasteur, 10000 Troyes'],
    ['la rue sans son numero', 'avenue Pasteur, 10000 Troyes'],
    ['une autre voie', '12 rue Pasteur, 10000 Troyes'],
    ['la meme voie dans une autre ville', '12 avenue Pasteur, 69003 Lyon'],
    ['une agence ailleurs, puis la bonne ville', '12 avenue Pasteur, 69003 Lyon – 4 rue Haute, 10000 Troyes'],
    ['le code postal loin de la voie', `12 avenue Pasteur, 69003 Lyon. ${'Nos agences partout en France. '.repeat(4)} 10000 Troyes`],
    ['le code postal seul', 'Plombier à 10000 Troyes'],
  ])('refuse %s', (_case, text) => {
    expect(addressAppearsIn(text, at('12 AVENUE PASTEUR'))).toBe(false)
  })

  it('trouve la bonne adresse apres une autre agence de la meme voie', () => {
    expect(addressAppearsIn('12 avenue Pasteur, 69003 Lyon et 12 avenue Pasteur, 10000 Troyes', at('12 AVENUE PASTEUR'))).toBe(true)
  })

  it('sans voie connue, ou sans code postal ni ville, ne dit rien', () => {
    expect(addressAppearsIn('10000 Troyes', at(null))).toBe(false)
    expect(addressAppearsIn('10000 Troyes', at('  '))).toBe(false)
    expect(addressAppearsIn('12 avenue Pasteur', at('12 AVENUE PASTEUR', null, null))).toBe(false)
  })
})

describe('isFound', () => {
  it('garde un domaine qui existe, avec ou sans site', () => {
    for (const result of ['web', 'mail', 'empty'] as const) expect(isFound(result), result).toBe(true)
    expect(isFound('absent')).toBe(false)
    expect(isFound('unknown')).toBe(false)
  })
})
