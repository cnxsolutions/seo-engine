import { describe, expect, it } from 'vitest'
import {
  END_OF_LIST, featureOf, isKeywordList, isPlace, isPoint, isQuery, isTrafficCheck, NOTHING_FOUND, placeAddress, readPlaces, readPoint, readPosition, searchAddress, type PlaceRow, type ResultRow,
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

describe('les etablissements d’une recherche (P9a)', () => {
  const card = (name: string, feature: number, overrides: Partial<PlaceRow> = {}): PlaceRow => ({ ...place(name, feature), stars: null, website: null, text: '', ...overrides })
  const one = (overrides: Partial<PlaceRow>) => readPlaces([card('Alpha', 0x1234567, overrides)])[0]

  it('dans l’ordre, sans les publicites ni les doublons', () => {
    const rows = [card('Pub', 1, { sponsored: true }), card('Alpha', 2), card('Alpha', 2), card('Beta', 3)]
    expect(readPlaces(rows).map(({ name, feature }) => [name, feature])).toEqual([['Alpha', '2'], ['Beta', '3']])
  })

  it('la note et les avis, comme Google les ecrit', () => {
    expect(one({ stars: '5,0\u00a0étoiles 1\u202f130\u00a0avis' })).toMatchObject({ rating: 5, reviews: 1130 })
    expect(one({ stars: '4,9 étoiles' })).toMatchObject({ rating: 4.9, reviews: null })
    expect(one({ text: 'Alpha | Aucun avis | Plombier' })).toMatchObject({ rating: null, reviews: 0 })
    expect(one({})).toMatchObject({ rating: null, reviews: null })
  })

  it('le telephone en dix chiffres, et rien d’un autre nombre', () => {
    expect(one({ text: 'Ouvert | 03 25 75 66 00 | Site Web' }).phone).toBe('0325756600')
    expect(one({ text: '+33 6 12 34 56 78' }).phone).toBe('0612345678')
    expect(one({ text: '20 Rue Maupertuis | 1–800 €' }).phone).toBeNull()
  })

  it('un site du web, jamais un lien de Google ni autre chose', () => {
    expect(one({ website: 'https://alpha.test/?utm_source=gmb' }).website).toBe('https://alpha.test/?utm_source=gmb')
    for (const refused of ['/aclk?sa=L', 'javascript:alert(1)', 'https://www.google.com/aclk?x', null]) expect(one({ website: refused }).website).toBeNull()
  })

  it('une recherche est un texte court', () => {
    expect(isQuery('plombier Brest')).toBe(true)
    for (const refused of ['', 'x'.repeat(121), 'a\nb', 3, null]) expect(isQuery(refused)).toBe(false)
  })
})

it('les phrases de Google', () => {
  expect(END_OF_LIST.test('Vous êtes arrivé à la fin de la liste.')).toBe(true)
  expect(NOTHING_FOUND.test('Impossible de trouver zzqx dans Google Maps')).toBe(true)
  expect(NOTHING_FOUND.test('Impossible de charger la carte')).toBe(false)
  expect(isTrafficCheck('https://www.google.com/sorry/index?continue=x')).toBe(true)
  expect(isTrafficCheck('https://www.google.com/maps/search/sorry/')).toBe(false)
})
