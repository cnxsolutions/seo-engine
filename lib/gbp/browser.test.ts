import { describe, expect, it, vi } from 'vitest'
import { mapsBrowserFromEnv, placeFinderFromEnv, postBrowserFromEnv, profileBrowserFromEnv } from './browser'

const ENV = { INDEXER_URL: 'http://indexer:8080/', INDEXER_TOKEN: 'jeton' }
const LISTED = { listing: '1234567890', feature: '9876543210', name: 'Plomberie Martin', address: null, verified: true }

const answering = (status: number, body: unknown) => vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }))
const browser = (fetchImpl: typeof fetch) => {
  const opened = profileBrowserFromEnv(ENV, fetchImpl)
  if (!opened) throw new Error('expected a browser')
  return opened
}

describe('the server’s Chrome', () => {
  it('is off without its address and its token', () => {
    expect(profileBrowserFromEnv({})).toBeNull()
    expect(profileBrowserFromEnv({ INDEXER_URL: 'http://indexer:8080' })).toBeNull()
    expect(profileBrowserFromEnv({ INDEXER_TOKEN: 'jeton' })).toBeNull()
  })

  it('asks for the list with the token, and gives it back', async () => {
    const fetchImpl = answering(200, { outcome: 'ok', detail: null, profiles: [LISTED] })
    expect(await browser(fetchImpl).list()).toEqual({ outcome: 'ok', detail: null, profiles: [LISTED] })
    const [address, init] = fetchImpl.mock.calls[0]
    expect(address).toBe('http://indexer:8080/profiles')
    expect(init).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer jeton' } })
  })

  it('names the profile it wants read', async () => {
    const fetchImpl = answering(200, { outcome: 'no_access', detail: 'x', reading: null })
    expect(await browser(fetchImpl).read('1234567890')).toEqual({ outcome: 'no_access', detail: 'x', reading: null })
    expect(fetchImpl.mock.calls[0][1]?.body).toBe('{"listing":"1234567890"}')
  })

  it('tells a Chrome that is taken from a Chrome that fails', async () => {
    expect(await browser(answering(409, {})).read('1')).toMatchObject({ outcome: 'busy', reading: null })
    expect(await browser(answering(500, {})).list()).toMatchObject({ outcome: 'failed', profiles: [] })
    expect(await browser(vi.fn<typeof fetch>().mockRejectedValue(new Error('ECONNREFUSED'))).list()).toMatchObject({ outcome: 'failed', detail: expect.stringContaining('ECONNREFUSED') })
  })

  it.each([
    ['another shape', { outcome: 'ok', detail: null, profiles: [{ ...LISTED, listing: '../x' }] }],
    ['an outcome it does not know', { outcome: 'parfait', detail: null, profiles: [] }],
  ])('believes nothing of %s', async (_what, body) => {
    expect(await browser(answering(200, body)).list()).toMatchObject({ outcome: 'failed', profiles: [] })
  })
})

describe('Google Maps', () => {
  const POINT = { lat: 48.3, lng: 4.07 }
  const POSITION = { keyword: 'agence web', outcome: 'found', rank: 4, read: 56, leaders: ['Alpha', 'Beta', 'Gamma'] }
  const maps = (fetchImpl: typeof fetch) => {
    const opened = mapsBrowserFromEnv(ENV, fetchImpl)
    if (!opened) throw new Error('expected a browser')
    return opened
  }

  it('is off without its address and its token', () => expect(mapsBrowserFromEnv({})).toBeNull())

  it('asks for a town, then for places seen from it', async () => {
    const town = answering(200, { outcome: 'ok', detail: null, point: POINT })
    expect(await maps(town).point('10000 Troyes')).toEqual({ outcome: 'ok', detail: null, point: POINT })
    expect(town.mock.calls[0]).toMatchObject(['http://indexer:8080/map-point', { body: '{"place":"10000 Troyes"}' }])

    const places = answering(200, { outcome: 'ok', detail: null, positions: [POSITION] })
    expect((await maps(places).positions(['agence web'], POINT, '42')).positions).toEqual([POSITION])
    expect(places.mock.calls[0]).toMatchObject(['http://indexer:8080/map-positions', { body: JSON.stringify({ keywords: ['agence web'], point: POINT, feature: '42' }) }])
  })

  it('keeps what was read before Google stopped it', async () => {
    expect(await maps(answering(200, { outcome: 'challenge', detail: 'x', positions: [POSITION] })).positions(['agence web'], POINT, '42')).toMatchObject({ outcome: 'challenge', positions: [POSITION] })
  })

  it.each([
    ['a place found without its rank', { ...POSITION, rank: null }],
    ['a rank for a profile that is absent', { ...POSITION, outcome: 'absent' }],
    ['a rank of zero', { ...POSITION, rank: 0 }],
  ])('believes nothing of %s', async (_what, position) => {
    expect(await maps(answering(200, { outcome: 'ok', detail: null, positions: [position] })).positions(['agence web'], POINT, '42')).toMatchObject({ outcome: 'failed', positions: [] })
  })

  it('tells a Chrome that is taken', async () => {
    expect(await maps(answering(409, {})).point('Troyes')).toMatchObject({ outcome: 'busy', point: null })
  })
})

describe('the posts of a profile', () => {
  const POST = { id: '2000000000000000022', text: 'Un post', state: 'online' }
  const DRAFT = { text: 'Un post', link: 'https://exemple.test/fuite' }
  const poster = (fetchImpl: typeof fetch) => {
    const opened = postBrowserFromEnv(ENV, fetchImpl)
    if (!opened) throw new Error('expected a browser')
    return opened
  }

  it('is off without its address and its token', () => expect(postBrowserFromEnv({})).toBeNull())

  it('reads the list, and sends a post with its link', async () => {
    const list = answering(200, { outcome: 'ok', detail: null, posts: [POST] })
    expect(await poster(list).posts('1234567890')).toEqual({ outcome: 'ok', detail: null, posts: [POST] })
    expect(list.mock.calls[0]).toMatchObject(['http://indexer:8080/posts', { body: '{"listing":"1234567890"}' }])
    const sent = answering(200, { outcome: 'ok', detail: null, posts: [POST], clicked: true })
    expect(await poster(sent).publish('1234567890', DRAFT)).toMatchObject({ outcome: 'ok', clicked: true, posts: [POST] })
    expect(sent.mock.calls[0]).toMatchObject(['http://indexer:8080/post-publish', { body: JSON.stringify({ listing: '1234567890', ...DRAFT }) }])
  })

  it('without an answer, it may have left; taken, it never started', async () => {
    const cut = vi.fn<typeof fetch>().mockRejectedValue(new Error('socket hang up'))
    expect(await poster(cut).publish('1', DRAFT)).toMatchObject({ outcome: 'failed', clicked: true, posts: [] })
    expect(await poster(answering(500, {})).publish('1', DRAFT)).toMatchObject({ clicked: true })
    expect(await poster(answering(200, { outcome: 'ok', posts: 'x' })).publish('1', DRAFT)).toMatchObject({ outcome: 'failed', clicked: true })
    expect(await poster(answering(409, {})).publish('1', DRAFT)).toMatchObject({ outcome: 'busy', clicked: false })
    expect(await poster(answering(200, { outcome: 'failed', detail: 'x', posts: [], clicked: false })).publish('1', DRAFT)).toMatchObject({ clicked: false })
  })
})

describe('whoever Maps shows for a search (P9a)', () => {
  const PLACE = { feature: '9876543210', name: 'Alpha', rating: 4.9, reviews: null, website: 'https://alpha.test/', phone: '0612345678' }
  const finder = (fetchImpl: typeof fetch) => {
    const opened = placeFinderFromEnv(ENV, fetchImpl)
    if (!opened) throw new Error('expected a finder')
    return opened
  }

  it('is off without its address and its token', () => expect(placeFinderFromEnv({})).toBeNull())

  it('asks for the words as typed, and gives the places back', async () => {
    const fetchImpl = answering(200, { outcome: 'ok', detail: null, places: [PLACE] })
    expect(await finder(fetchImpl).search('plombier Brest')).toEqual({ outcome: 'ok', detail: null, places: [PLACE] })
    expect(fetchImpl.mock.calls[0]).toMatchObject(['http://indexer:8080/map-search', { body: '{"query":"plombier Brest"}' }])
  })

  it('tells what could not be read from what holds nothing, and a Chrome that is taken from both', async () => {
    expect(await finder(answering(200, { outcome: 'unreadable', detail: 'x', places: [] })).search('x')).toMatchObject({ outcome: 'unreadable' })
    expect(await finder(answering(409, {})).search('x')).toMatchObject({ outcome: 'busy', places: [] })
  })

  it.each([
    ['a site that is not one', { ...PLACE, website: 'javascript:alert(1)' }],
    ['a telephone that is not one', { ...PLACE, phone: '12' }],
  ])('believes nothing of %s', async (_what, place) => {
    expect(await finder(answering(200, { outcome: 'ok', detail: null, places: [place] })).search('x')).toMatchObject({ outcome: 'failed', places: [] })
  })
})
