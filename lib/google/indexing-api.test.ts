// ─────────────────────────────────────────────────────────────────────────────
// indexing-api — the service account JWT that Google actually accepts
//
// The module exists because its predecessor signed with standard base64
// (`btoa`): `=` padding, `+` and `/`, which Google rejects before reading the
// signature. These tests sign with a real RSA key generated on the spot and
// check what Google checks — base64url segments, claims, a signature the public
// key verifies — then what the « Vérifier » button of Paramètres sees: a token,
// or Google's refusal with its reason. No network.
// ─────────────────────────────────────────────────────────────────────────────

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

let privateKeyPem = ''
let publicKey: CryptoKey

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  )
  publicKey = pair.publicKey
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
  const body = Buffer.from(pkcs8).toString('base64').replace(/(.{64})/g, '$1\n')
  // Escaped newlines: the form a key takes once pasted into an env var.
  privateKeyPem = `-----BEGIN PRIVATE KEY-----\\n${body.replace(/\n/g, '\\n')}\\n-----END PRIVATE KEY-----\\n`
})

afterEach(() => {
  vi.unstubAllGlobals()
})

async function load() {
  return import('./indexing-api')
}

function decodeSegment(segment: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')) as Record<string, unknown>
}

describe('base64UrlEncode', () => {
  it('never emits padding, + or /', async () => {
    const { base64UrlEncode } = await load()
    // 0xfb 0xff is « +/8= » in standard base64.
    expect(base64UrlEncode(new Uint8Array([0xfb, 0xff]))).toBe('-_8')
    expect(base64UrlEncode('a')).toBe('YQ')
  })
})

describe('signServiceAccountJwt', () => {
  it('produces a JWT whose claims and signature Google can verify', async () => {
    const { signServiceAccountJwt } = await load()
    const jwt = await signServiceAccountJwt(
      { client_email: 'indexing@projet.iam.gserviceaccount.com', private_key: privateKeyPem },
      'https://www.googleapis.com/auth/indexing',
      1_790_000_000
    )

    const [header, payload, signature] = jwt.split('.')
    expect(jwt).not.toMatch(/[=+/]/)
    expect(decodeSegment(header)).toEqual({ alg: 'RS256', typ: 'JWT' })
    expect(decodeSegment(payload)).toEqual({
      iss: 'indexing@projet.iam.gserviceaccount.com',
      scope: 'https://www.googleapis.com/auth/indexing',
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1_790_000_000,
      exp: 1_790_003_600,
    })

    const verified = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      Buffer.from(signature, 'base64url'),
      new TextEncoder().encode(`${header}.${payload}`)
    )
    expect(verified).toBe(true)
  })
})

describe('getServiceAccountAccessToken', () => {
  // A function, not a constant: the key only exists once beforeAll has run.
  const account = () => ({ client_email: 'indexing@projet.iam.gserviceaccount.com', private_key: privateKeyPem })

  it('exchanges a signed JWT for a token', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return new Response(JSON.stringify({ access_token: 'jeton', expires_in: 3600 }), { status: 200 })
    }))
    const { getServiceAccountAccessToken, INDEXING_SCOPE } = await load()

    expect(await getServiceAccountAccessToken(account(), INDEXING_SCOPE)).toBe('jeton')

    const form = new URLSearchParams(String(calls[0].init?.body))
    expect(calls[0].url).toBe('https://oauth2.googleapis.com/token')
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer')
    expect(form.get('assertion')?.split('.')).toHaveLength(3)
  })

  it('asks Google every time: the « Vérifier » button tests the account, not a cache', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ access_token: 'jeton' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const { getServiceAccountAccessToken, INDEXING_SCOPE } = await load()

    await getServiceAccountAccessToken(account(), INDEXING_SCOPE)
    await getServiceAccountAccessToken(account(), INDEXING_SCOPE)

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('names Google’s refusal', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid JWT Signature.' }), { status: 400 })
    ))
    const { getServiceAccountAccessToken, INDEXING_SCOPE } = await load()

    await expect(getServiceAccountAccessToken(account(), INDEXING_SCOPE))
      .rejects.toThrow('Google service account auth failed: Invalid JWT Signature.')
  })
})
