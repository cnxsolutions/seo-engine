import { describe, expect, it } from 'vitest'
import { customersFrom } from './demand'

describe('customersFrom — recherches, clics, appels (A7)', () => {
  it.each([
    // 1 000 × 12 % ÷ 10 = 12 ; 10 000 × 15 % ÷ 10 = 150
    ['une grande ville', { low: 1_000, high: 10_000 }, { low: 12, high: 150, per: 'month' }],
    // 1,2 et 15
    ['une ville moyenne', { low: 100, high: 1_000 }, { low: 1, high: 15, per: 'month' }],
    // 0,12 et 1,5 par mois : 1,44 et 18 par an
    ['une petite ville, par an', { low: 10, high: 100 }, { low: 1, high: 18, per: 'year' }],
    // 5,76 et 7,2
    ['un chiffre exact', { low: 480, high: 480 }, { low: 5, high: 7, per: 'month' }],
  ])('%s', (_what, demand, expected) => {
    expect(customersFrom(demand)).toEqual(expected)
  })

  it('presque personne ne cherche : rien a dire', () => {
    expect(customersFrom({ low: 0, high: 10 })).toBeNull()
    expect(customersFrom({ low: 0, high: 0 })).toBeNull()
  })

  it('n arrondit jamais au-dessus du calcul', () => {
    for (let searches = 7; searches < 5_000; searches += 13) {
      const customers = customersFrom({ low: searches, high: searches })
      if (!customers) continue
      const months = customers.per === 'year' ? 12 : 1
      expect(customers.low).toBeLessThanOrEqual((searches * months * 12) / 1_000)
      expect(customers.high).toBeLessThanOrEqual((searches * months * 15) / 1_000)
    }
  })
})
