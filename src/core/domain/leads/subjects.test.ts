import { describe, expect, it } from 'vitest'
import { atTown, pageSubjects, townLabel } from './subjects'

describe('pageSubjects — trois pages par métier (AUD-2)', () => {
  it('trouve le métier par le préfixe le plus long du code NAF', () => {
    expect(pageSubjects('43.22A', 'TROYES')[0]).toBe('Plombier à Troyes : dépannage rapide et devis gratuit')
    // 43.21 est l'électricité, pas le bâtiment en général (43).
    expect(pageSubjects('43.21A', 'TROYES')[0]).toMatch(/^Électricien à Troyes/)
    expect(pageSubjects('43.50Z', 'TROYES')[0]).toMatch(/^Entreprise du bâtiment à Troyes/)
  })

  it('rend toujours trois sujets distincts, même pour une activité inconnue ou absente', () => {
    for (const activity of ['43.22A', '99.99Z', null]) {
      const subjects = pageSubjects(activity, 'TROYES')
      expect(subjects).toHaveLength(3)
      expect(new Set(subjects).size).toBe(3)
    }
    expect(pageSubjects(null, null)[0]).toBe('Vos services dans votre secteur : la page que vos futurs clients cherchent')
  })
})

describe('la ville', () => {
  it('écrit la commune de Sirene en casse de titre, sans arrondissement ni cedex', () => {
    expect(townLabel('SAINT-ANDRE-LES-VERGERS')).toBe('Saint-Andre-les-Vergers')
    expect(townLabel('PARIS 15')).toBe('Paris')
    expect(townLabel('LYON 3EME')).toBe('Lyon')
    expect(townLabel('TROYES CEDEX')).toBe('Troyes')
    expect(townLabel("L'ISLE-ADAM")).toBe("L'Isle-Adam")
    expect(townLabel("VILLENEUVE-D'ASCQ")).toBe("Villeneuve-d'Ascq")
    expect(townLabel('  ')).toBeNull()
  })

  it('met l article que le français demande', () => {
    expect(atTown('LE MANS')).toBe('au Mans')
    expect(atTown('LES ULIS')).toBe('aux Ulis')
    expect(atTown('LA ROCHELLE')).toBe('à La Rochelle')
    expect(atTown(null)).toBe('dans votre secteur')
  })
})
