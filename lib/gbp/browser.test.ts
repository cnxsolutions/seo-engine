import { describe, expect, it, vi } from 'vitest'
import { mapsBrowserFromEnv, profileBrowserFromEnv } from './browser'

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
