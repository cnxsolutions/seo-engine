import { describe, expect, it, vi } from 'vitest'
import { checkPageSpeedKey, testOnPhone } from './pagespeed'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const refusal = (status: number, reason: string, message = '') => json(status, { error: { code: status, message, details: [{ '@type': 'x', reason }] } })
const answer = (overrides: Record<string, unknown> = {}) => ({
  lighthouseResult: {
    categories: { performance: { score: 0.86 }, accessibility: { score: 1 }, 'best-practices': { score: null }, seo: { score: 0.92 } },
    audits: { 'largest-contentful-paint': { numericValue: 2403.7 } },
    ...overrides,
  },
})
const given = (response: Response | Error) => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    if (response instanceof Error) throw response
    return response
  })
  return { fetch }
}

describe('testOnPhone', () => {
  it('lit les quatre notes sur 100 et le temps d affichage', async () => {
    const deps = given(json(200, answer()))
    expect(await testOnPhone('https://site.test/?a=1&b=2', 'CLE', deps)).toEqual({ ok: true, test: { speed: 86, accessibility: 100, quality: null, seo: 92, mainContentMs: 2404 } })
    const [address, init] = deps.fetch.mock.calls[0]
    const url = new URL(String(address))
    expect(url.searchParams.get('url')).toBe('https://site.test/?a=1&b=2')
    expect(url.searchParams.get('strategy')).toBe('mobile')
    expect(url.searchParams.getAll('category')).toEqual(['performance', 'accessibility', 'best-practices', 'seo'])
    // La cle voyage dans un en-tete, jamais dans une adresse.
    expect(String(address)).not.toContain('CLE')
    expect(new Headers(init?.headers).get('X-Goog-Api-Key')).toBe('CLE')
  })

  it.each([
    ['une page que Google n a pas pu ouvrir', json(200, answer({ runtimeError: { code: 'NO_FCP' } })), /NO_FCP/],
    ['une reponse illisible', json(200, { autre: true }), /illisible/],
    ['un quota atteint', refusal(429, 'RATE_LIMIT_EXCEEDED'), /Quota/],
    ['une panne', new Error('reseau coupe'), /injoignable/],
    ['un test trop long', Object.assign(new Error('x'), { name: 'TimeoutError' }), /trop de temps/],
  ])('%s : pas de test, et la raison sans l adresse testee (R14)', async (_what, response, reason) => {
    const result = await testOnPhone('https://site.test/', 'CLE', given(response))
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(reason) })
    expect(JSON.stringify(result)).not.toMatch(/site\.test|CLE/)
  })
})

describe('checkPageSpeedKey — « Vérifier la clé »', () => {
  it('accepte une cle que Google accepte', async () => {
    expect(await checkPageSpeedKey('CLE', given(json(200, answer())))).toMatchObject({ ok: true })
  })

  it.each([
    [refusal(400, 'API_KEY_INVALID'), /ne connaît pas cette clé/],
    [refusal(403, 'API_KEY_IP_ADDRESS_BLOCKED', 'The provided API key has an IP address restriction. The originating IP address of the call (203.0.113.7) violates this restriction.'), /\(203\.0\.113\.7\).*adresses IP autorisées/],
    [refusal(403, 'API_KEY_SERVICE_BLOCKED'), /limitée à d’autres API/],
    [refusal(403, 'SERVICE_DISABLED'), /n’est pas activée/],
    [refusal(403, 'ACCESS_DENIED'), /403 \(ACCESS_DENIED\)/],
    [new Response('<html>', { status: 502 }), /502/],
  ])('dit quoi corriger (%#)', async (response, message) => {
    expect(await checkPageSpeedKey('CLE', given(response))).toEqual({ ok: false, message: expect.stringMatching(message) })
  })
})
