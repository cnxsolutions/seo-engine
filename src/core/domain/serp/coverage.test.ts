import { describe, expect, it } from 'vitest'
import { readDeclaredCoverage } from './coverage'

const asked = [
  'Quel est le prix d’un plombier à Troyes ?',
  'Comment détecter une fuite d’eau ?',
  'Un plombier intervient-il le dimanche ?',
]

describe('readDeclaredCoverage — la couverture rendue par le rédacteur (SERP-4)', () => {
  it('une ligne par question posée, dans l’ordre de la consigne, quel que soit l’ordre de la réponse', () => {
    const coverage = readDeclaredCoverage(asked, [
      { question: 'Comment détecter une fuite d’eau ?', heading: 'Comment repérer une fuite d’eau chez soi ?', skippedBecause: '' },
      { question: 'Quel est le prix d’un plombier à Troyes ?', heading: '', skippedBecause: 'Aucun tarif dans les données fournies.' },
    ])

    expect(coverage).toEqual([
      { question: asked[0], heading: null, skippedBecause: 'Aucun tarif dans les données fournies.' },
      { question: asked[1], heading: 'Comment repérer une fuite d’eau chez soi ?', skippedBecause: null },
      // Ni reprise ni écartée : le L12b la comptera manquante.
      { question: asked[2], heading: null, skippedBecause: null },
    ])
  })

  it('reconnaît une question reprise avec d’autres mots, accents et casse compris', () => {
    const coverage = readDeclaredCoverage(asked, [
      { question: 'un plombier intervient il le DIMANCHE', heading: 'Intervention le dimanche' },
      { question: 'Le prix d’un plombier à Troyes ?', heading: 'Combien coûte un plombier à Troyes ?' },
    ])
    expect(coverage[0].heading).toBe('Combien coûte un plombier à Troyes ?')
    expect(coverage[2].heading).toBe('Intervention le dimanche')
  })

  it('un titre l’emporte sur un motif donné en même temps', () => {
    const [first] = readDeclaredCoverage(asked.slice(0, 1), [
      { question: asked[0], heading: 'Les tarifs', skippedBecause: 'pas de prix' },
    ])
    expect(first).toEqual({ question: asked[0], heading: 'Les tarifs', skippedBecause: null })
  })

  it('une réponse absente ou mal formée laisse chaque question sans titre ni motif', () => {
    for (const raw of [undefined, null, 'texte', {}, [null, 42, { question: asked[0] }]]) {
      expect(readDeclaredCoverage(asked, raw).every((entry) => !entry.heading && !entry.skippedBecause)).toBe(true)
    }
  })

  it('une même entrée ne couvre jamais deux questions', () => {
    const coverage = readDeclaredCoverage(
      ['Quel prix pour un plombier ?', 'Quel prix pour un plombier le week-end ?'],
      [{ question: 'Quel prix pour un plombier ?', heading: 'Les prix' }]
    )
    expect(coverage.filter((entry) => entry.heading)).toHaveLength(1)
  })
})
