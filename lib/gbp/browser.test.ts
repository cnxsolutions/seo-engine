import { describe, expect, it, vi } from 'vitest'
import { profileBrowserFromEnv } from './browser'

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
