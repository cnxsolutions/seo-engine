import { describe, expect, it } from 'vitest'
import { readTowns, townsOf } from './towns'

const towns = townsOf(['Châlons-en-Champagne', 'Marne', 'Haute-Marne', 'Mairy-sur-Marne', 'Sens'])

describe('readTowns', () => {
  it('reads the short name people type', () => {
    expect(readTowns('Couvreur Châlons', towns)).toEqual({ towns: ['chalons en champagne'], rest: 'couvreur' })
    expect(readTowns('couvreur chalons en champagne', towns)).toEqual({ towns: ['chalons en champagne'], rest: 'couvreur' })
  })

  it('takes the longest name first: « haute marne » is not « marne »', () => {
    expect(readTowns('toiture haute marne', towns).towns).toEqual(['haute marne'])
    expect(readTowns('couvreur mairy sur marne', towns).towns).toEqual(['mairy sur marne'])
  })

  it('matches whole words only, and says when no town is named', () => {
    expect(readTowns('essentiel couvreur', towns)).toEqual({ towns: [], rest: 'essentiel couvreur' })
  })

  it('reads every town of a keyword, sorted', () => {
    expect(readTowns('agence sens marne', towns).towns).toEqual(['marne', 'sens'])
  })
})

describe('townsOf', () => {
  it('drops blanks and duplicates, and shortens only names long enough', () => {
    expect(townsOf(['', 'Sens', 'sens', 'Aix-en-Provence'])).toEqual([
      { name: 'sens', forms: ['sens'] },
      { name: 'aix en provence', forms: ['aix en provence'] },
    ])
  })
})
