import { describe, expect, it } from 'vitest'
import {
  END_OF_LIST, featureOf, isKeywordList, isPlace, isPoint, isTrafficCheck, NOTHING_FOUND, placeAddress, readPoint, readPosition, searchAddress, type ResultRow,
} from './maps-screen.ts'

/** Numeros inventes : 0x2a vaut 42. */
const place = (name: string, feature: number, overrides: Partial<ResultRow> = {}): ResultRow => ({
  name, sponsored: false, href: `https://www.google.com/maps/place/x/data=!4m7!3m6!1s0x47ee990000000001:0x${feature.toString(16)}!8m2!3d48.29!4d4.07?hl=fr`, ...overrides,
})
const OTHERS = [place('Alpha', 1), place('Beta', 2), place('Gamma', 3), place('Delta', 4)]

describe('ce que le moteur peut demander', () => {
  it('un ou deux mots-cles, courts, sans caractere de controle', () => {
    expect(isKeywordList(['agence web'])).toBe(true)
    expect(isKeywordList(['agence web', 'création de site'])).toBe(true)
    for (const refused of [[], ['a', 'b', 'c'], ['x'.repeat(81)], [' '], ['agence\nweb'], [3], 'agence web', null]) expect(isKeywordList(refused)).toBe(false)
  })

  it('une ville et un point sur la carte', () => {
    expect(isPlace('10000 Troyes, France')).toBe(true)
    expect(isPlace('')).toBe(false)
    expect(isPoint({ lat: 48.29, lng: 4.07 })).toBe(true)
    for (const refused of [{ lat: 91, lng: 0 }, { lat: '48', lng: 4 }, { lat: NaN, lng: 4 }, {}, null]) expect(isPoint(refused)).toBe(false)
  })

  it('le texte ne sort jamais de sa place dans l’adresse', () => {
    expect(placeAddress('10000 Troyes, France')).toBe('https://www.google.com/maps/search/10000%20Troyes%2C%20France?hl=fr')
    expect(searchAddress(' toit/../ouvert?x=1#y ', { lat: 48.2973, lng: 4.0744 })).toBe('https://www.google.com/maps/search/toit%2F..%2Fouvert%3Fx%3D1%23y/@48.297300,4.074400,13z?hl=fr')
  })
})

describe('le centre d’une ville', () => {
  it('la ville elle-meme plutot que le milieu de la carte', () => {
    expect(readPoint('https://www.google.com/maps/place/Troyes/@48.28,4.05,13z/data=!4m6!3m5!1s0x1:0x2!8m2!3d48.2973!4d4.0744')).toEqual({ lat: 48.2973, lng: 4.0744 })
    expect(readPoint('https://www.google.com/maps/place/Troyes/@48.28,-4.05,13z')).toEqual({ lat: 48.28, lng: -4.05 })
  })

  it('rien quand l’adresse ne le dit pas', () => {
    expect(readPoint('https://www.google.com/maps/search/troyes')).toBeNull()
    expect(readPoint('https://www.google.com/maps/place/x/@148.28,4.05,13z')).toBeNull()
  })
})

describe('le numero d’une fiche', () => {
  it('se lit en hexadecimal dans l’adresse, et se compare en decimal sans perdre un chiffre', () => {
    expect(featureOf('/maps/place/x/data=!1s0x47ee99:0x2a!8m2')).toBe('42')
    expect(featureOf('/maps/place/x/data=!1s0x47ee99%3A0xffffffffffffffff')).toBe('18446744073709551615')
    expect(featureOf('/maps/place/x')).toBeNull()
  })
})

describe('la place', () => {
  it('le rang de la fiche, et les trois premiers', () => {
    expect(readPosition('agence web', OTHERS, '4')).toEqual({ keyword: 'agence web', outcome: 'found', rank: 4, read: 4, leaders: ['Alpha', 'Beta', 'Gamma'] })
  })

  it('une publicite ne compte pas, meme la sienne, et un doublon non plus', () => {
    const rows = [place('Pub', 9, { sponsored: true }), place('Delta', 4, { sponsored: true }), OTHERS[0], OTHERS[0], OTHERS[3]]
    expect(readPosition('x', rows, '4')).toMatchObject({ outcome: 'found', rank: 2, read: 2, leaders: ['Alpha', 'Delta'] })
  })

  it('le meme nom sans le meme numero n’est pas la fiche', () => {
    expect(readPosition('x', OTHERS, '999')).toMatchObject({ outcome: 'absent', rank: null, read: 4 })
  })

  it('une liste ou rien ne se lit n’est pas une absence', () => {
    expect(readPosition('x', [], '4')).toMatchObject({ outcome: 'unreadable', read: 0 })
    expect(readPosition('x', [{ name: 'Alpha', href: '/maps/place/x', sponsored: false }], '4')).toMatchObject({ outcome: 'unreadable' })
  })
})

it('les phrases de Google', () => {
  expect(END_OF_LIST.test('Vous êtes arrivé à la fin de la liste.')).toBe(true)
  expect(NOTHING_FOUND.test('Impossible de trouver zzqx dans Google Maps')).toBe(true)
  expect(NOTHING_FOUND.test('Impossible de charger la carte')).toBe(false)
  expect(isTrafficCheck('https://www.google.com/sorry/index?continue=x')).toBe(true)
  expect(isTrafficCheck('https://www.google.com/maps/search/sorry/')).toBe(false)
})
