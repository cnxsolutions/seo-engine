import { describe, expect, it } from 'vitest'
import { checkBusiness, isListed, nameQuery, standingOf, tradeQuery, type Place, type ReadBusiness } from './standing'

const SITE = 'Plomberie du Lac — dépannage de plomberie et chauffage à Brest et dans le Finistère. Travaux de couverture sur devis.'
const read = (overrides: Partial<ReadBusiness> = {}): ReadBusiness => ({ audience: 'local', trade: 'plombier', quote: 'dépannage de plomberie et chauffage', town: 'Brest', products: [], selling: null, ...overrides })

describe('ce que le site dit de son metier (A1)', () => {
  it('garde un metier dont le passage est bien sur le site, et une ville qu il nomme', () => {
    expect(checkBusiness(read(), SITE)).toEqual({ audience: 'local', trade: 'plombier', town: 'Brest' })
    expect(checkBusiness(read({ trade: 'Couvreur', quote: 'Travaux de couverture' }), SITE)).toMatchObject({ trade: 'couvreur' })
  })

  it.each([
    ['un passage invente', { quote: 'plombier agréé depuis 1980' }],
    ['un metier que le passage ne dit pas', { trade: 'électricien' }],
    ['un metier sans passage', { quote: null }],
    ['une phrase a la place d un metier', { trade: 'plombier chauffagiste climaticien frigoriste couvreur', quote: 'dépannage de plomberie et chauffage' }],
    ['autre chose que des mots', { trade: 'plombier"><script>' }],
  ])('refuse %s', (_what, overrides) => {
    expect(checkBusiness(read(overrides), SITE).trade).toBeNull()
  })

  it('refuse une ville que le site ne nomme pas', () => {
    expect(checkBusiness(read({ town: 'Quimper' }), SITE).town).toBeNull()
    // Un morceau de mot n'est pas une ville.
    expect(checkBusiness(read({ town: 'Finist' }), SITE).town).toBeNull()
  })

  it('cherche ce qu un client tape, et le nom sans sa forme juridique', () => {
    expect(tradeQuery('plombier', 'Brest')).toBe('plombier Brest')
    expect(nameQuery('SARL PLOMBERIE DU LAC', 'Brest')).toBe('plomberie du lac Brest')
    expect(nameQuery('SAS', 'Brest')).toBeNull()
  })
})

const place = (n: number, overrides: Partial<Place> = {}): Place => ({
  feature: String(10_000 + n), name: `Plombier ${n}`, rating: 4.8, reviews: 10 * n, website: `https://plombier-${n}.test/`, phone: `02000000${String(n).padStart(2, '0')}`, ...overrides,
})
const LIST = Array.from({ length: 25 }, (_, index) => place(index + 1))
const LAC = { name: 'PLOMBERIE DU LAC', hosts: ['plomberie-du-lac.fr'], phones: ['0298000000'] }

describe('sa place, et le premier concurrent', () => {
  it('se reconnait a son site ou a son telephone, jamais a son nom (A3)', () => {
    const bySite = [...LIST.slice(0, 3), place(4, { website: 'https://www.plomberie-du-lac.fr/?utm_source=gmb' })]
    expect(standingOf(bySite, null, LAC)).toMatchObject({ outcome: 'ranked', rank: 4, resultsRead: 4 })
    const byPhone = [place(1, { website: null, phone: '0298000000' }), ...LIST.slice(1)]
    expect(standingOf(byPhone, null, LAC)).toMatchObject({ outcome: 'ranked', rank: 1, competitor: { name: 'Plombier 2', rank: 2 } })
    expect(isListed([place(1, { name: 'Plomberie du Lac' })], LAC)).toBe(false)
  })

  it('le concurrent est le premier qui a un site a lui (A2)', () => {
    const list = [place(1, { website: null }), place(2, { website: 'https://www.facebook.com/plombier2' }), place(3, { website: 'https://www.doctolib.fr/plombier-3' }), ...LIST.slice(3)]
    expect(standingOf(list, [], LAC).competitor).toEqual({ name: 'Plombier 4', rating: 4.8, reviews: 40, website: 'https://plombier-4.test/', rank: 4 })
    expect(standingOf([place(1, { website: null })], [], LAC).competitor).toBeNull()
  })

  it('garde les trois premiers que voit un client, sans le prospect (P9b)', () => {
    const list = [LIST[0], place(2, { website: 'https://plomberie-du-lac.fr/' }), place(3, { website: null }), LIST[3], LIST[4]]
    expect(standingOf(list, null, LAC)).toMatchObject({ rank: 2, leaders: [{ name: 'Plombier 1', rank: 1 }, { name: 'Plombier 3', rank: 3, website: null }, { name: 'Plombier 4', rank: 4 }] })
    expect(standingOf(list, null, LAC).leaders).toHaveLength(3)
  })

  it('absent se dit seulement apres vingt resultats et une recherche par son nom (A4)', () => {
    expect(standingOf(LIST, [place(90)], LAC)).toMatchObject({ outcome: 'absent', rank: null, own: null, resultsRead: 25 })
    expect(standingOf(LIST, null, LAC).outcome).toBe('unsure')
    expect(standingOf(LIST.slice(0, 19), [], LAC).outcome).toBe('unsure')
  })

  it('absent ne se dit ni d une liste sans site ni telephone, ni quand une fiche porte son nom (A4)', () => {
    const restaurants = LIST.map((entry) => ({ ...entry, website: null, phone: null }))
    expect(standingOf(restaurants, [], LAC).outcome).toBe('unsure')
    const namesake = place(90, { name: 'Plomberie du Lac - Brest', website: null, phone: null })
    expect(standingOf(LIST, [namesake], LAC)).toMatchObject({ outcome: 'unsure', own: null })
    expect(standingOf([...LIST, namesake], [], LAC).outcome).toBe('unsure')
  })

  it('reconnu par son nom puis son site, il est place par le numero de sa fiche', () => {
    const restaurants = LIST.map((entry) => ({ ...entry, website: null, phone: null }))
    const own = { ...restaurants[6], website: 'https://plomberie-du-lac.fr/' }
    expect(standingOf(restaurants, [own], LAC)).toMatchObject({ outcome: 'ranked', rank: 7, own: { website: 'https://plomberie-du-lac.fr/' } })
  })

  it('une fiche trouvee par son nom seulement n est pas absente', () => {
    const own = place(90, { name: 'Lac', website: 'https://plomberie-du-lac.fr/', reviews: 0, rating: null })
    expect(standingOf(LIST, [own], LAC)).toMatchObject({ outcome: 'unranked', rank: null, own: { name: 'Lac', reviews: 0 } })
  })
})
