// ─────────────────────────────────────────────────────────────────────────────
// proxy.ts — the two doors (ACC-5): Basic for the operator, a Supabase session
// for the client space, and never one in place of the other.
// ─────────────────────────────────────────────────────────────────────────────

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'

const claims = vi.hoisted(() => ({ current: null as { sub: string } | null }))

vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({
    auth: { getClaims: async () => ({ data: claims.current ? { claims: claims.current } : null, error: null }) },
  }),
}))

import { config, proxy } from './proxy'

const SECRET = 'operator-secret-of-32-characters!'
const basic = (secret: string) => `Basic ${Buffer.from(`operateur:${secret}`).toString('base64')}`

function request(path: string, init: { method?: string; headers?: Record<string, string> } = {}) {
  return new NextRequest(`http://localhost:3000${path}`, {
    method: init.method ?? 'GET',
    headers: { host: 'localhost:3000', ...init.headers },
  })
}

const passesThrough = (response: Response) => response.headers.get('x-middleware-next') === '1'

beforeEach(() => {
  vi.stubEnv('APP_ACCESS_SECRET', SECRET)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key')
  claims.current = null
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('porte operateur', () => {
  it('reste fermee sans secret configure, espace client compris', async () => {
    vi.stubEnv('APP_ACCESS_SECRET', '')
    expect((await proxy(request('/dashboard'))).status).toBe(503)
    expect((await proxy(request('/espace'))).status).toBe(503)
  })

  it('demande le secret par un defi Basic', async () => {
    const response = await proxy(request('/dashboard'))
    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toMatch(/^Basic /)
  })

  it('laisse passer l operateur', async () => {
    expect(passesThrough(await proxy(request('/dashboard', { headers: { authorization: basic(SECRET) } })))).toBe(true)
  })

  it('ne s ouvre pas pour une session client', async () => {
    claims.current = { sub: 'user-1' }
    expect((await proxy(request('/api/sites'))).status).toBe(401)
  })

  it('garde les chemins qui ressemblent seulement a l espace client', async () => {
    for (const path of ['/espacex', '/api/espace-admin', '/authentification']) {
      expect((await proxy(request(path))).status).toBe(401)
    }
  })
})

describe('porte de l espace client', () => {
  it('envoie une page sans session vers la connexion, sans defi Basic', async () => {
    const response = await proxy(request('/espace'))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('http://localhost:3000/espace/connexion')
    expect(response.headers.get('www-authenticate')).toBeNull()
  })

  it('retient la page demandee pour y revenir apres la connexion', async () => {
    const response = await proxy(request('/espace/demandes?site=1'))
    expect(new URL(response.headers.get('location') ?? '').searchParams.get('suite')).toBe('/espace/demandes?site=1')
  })

  it('refuse un appel d API sans session par un 401 sans defi Basic', async () => {
    const response = await proxy(request('/api/espace/sites'))
    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toBeNull()
  })

  it('ouvre la connexion, ses deux appels, le lien de l e-mail et la deconnexion sans session', async () => {
    for (const path of ['/espace/connexion', '/api/espace/connexion/code', '/auth/callback', '/auth/deconnexion']) {
      const response = await proxy(request(path, { method: path.startsWith('/api/') ? 'POST' : 'GET' }))
      expect(passesThrough(response), path).toBe(true)
    }
  })

  it('laisse passer une session, sans cache partage', async () => {
    claims.current = { sub: 'user-1' }
    const response = await proxy(request('/espace'))
    expect(passesThrough(response)).toBe(true)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('refuse une ecriture venue d un autre site', async () => {
    claims.current = { sub: 'user-1' }
    const response = await proxy(request('/api/espace/connexion/code', { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } }))
    expect(response.status).toBe(403)
  })

  it('se ferme sans cle publique, sans fermer la console', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '')
    expect((await proxy(request('/espace'))).status).toBe(503)
    expect(passesThrough(await proxy(request('/dashboard', { headers: { authorization: basic(SECRET) } })))).toBe(true)
  })
})

describe('adresse de la prospection (leads.<domaine>)', () => {
  const LEADS = { host: 'leads.cnx-solutions.fr' }
  const TOKEN = 'k3Jx9QwZr7Vb2Lm8Np4Ts1'
  const onLeads = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
    request(path, { ...init, headers: { ...LEADS, ...init.headers } })

  it('mene la racine a la prospection, derriere le secret', async () => {
    expect((await proxy(onLeads('/'))).status).toBe(401)
    const response = await proxy(onLeads('/', { headers: { authorization: basic(SECRET) } }))
    expect(new URL(response.headers.get('x-middleware-rewrite') ?? '').pathname).toBe('/leads')
  })

  it('ne touche pas la racine du moteur', async () => {
    const response = await proxy(request('/', { headers: { authorization: basic(SECRET) } }))
    expect(passesThrough(response)).toBe(true)
    expect(response.headers.get('x-middleware-rewrite')).toBeNull()
  })

  it('ouvre sans secret l audit, la desinscription et son envoi en un clic, sans cache partage', async () => {
    for (const [path, method] of [[`/a/${TOKEN}`, 'GET'], [`/desinscription/${TOKEN}`, 'GET'], [`/api/leads/desinscription/${TOKEN}`, 'POST']]) {
      const response = await proxy(onLeads(path, { method }))
      expect(passesThrough(response), path).toBe(true)
      expect(response.headers.get('cache-control'), path).toBe('private, no-store')
      expect(response.headers.get('www-authenticate'), path).toBeNull()
    }
  })

  it('accepte un jeton au format uuid', async () => {
    expect(passesThrough(await proxy(onLeads('/a/0b9f4c1e-6a2d-4c8e-9f3a-1d2e3f4a5b6c')))).toBe(true)
  })

  it('garde tout chemin qui ne fait que ressembler a une page publique', async () => {
    for (const path of [
      '/a', '/a/', `/ab/${TOKEN}`, `/a/${TOKEN}/x`, `/a/${TOKEN}.json`, '/a/court',
      `/a/${'x'.repeat(65)}`, '/a/%3Cscript%3E-%3C%2Fscript%3E-xxxxxx', `/desinscription`, `/api/leads/${TOKEN}`,
      `/api/leads/desinscription/${TOKEN}/confirmer`, '/leads', '/dashboard', '/api/sites',
    ]) {
      expect((await proxy(onLeads(path))).status, path).toBe(401)
    }
  })

  it('ne rend pas ces pages publiques sur l adresse du moteur', async () => {
    for (const path of [`/a/${TOKEN}`, `/desinscription/${TOKEN}`, `/api/leads/desinscription/${TOKEN}`]) {
      expect((await proxy(request(path, { method: path.startsWith('/api/') ? 'POST' : 'GET' }))).status, path).toBe(401)
    }
  })

  it('refuse une desinscription postee par un autre site, pas celle d une messagerie', async () => {
    const path = `/api/leads/desinscription/${TOKEN}`
    expect((await proxy(onLeads(path, { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } }))).status).toBe(403)
    // RFC 8058 : la messagerie poste depuis son serveur, sans Sec-Fetch-Site.
    expect(passesThrough(await proxy(onLeads(path, { method: 'POST' })))).toBe(true)
  })

  it('sert ces pages avec une CSP a nonce, la meme pour Next et pour le navigateur, et sans referent ni indexation', async () => {
    const response = await proxy(onLeads(`/a/${TOKEN}`))
    const csp = response.headers.get('content-security-policy') ?? ''
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/)
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).not.toContain('unsafe-inline')
    // Next lit le nonce dans l'en-tete de la REQUETE.
    expect(response.headers.get('x-middleware-request-content-security-policy')).toBe(csp)
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    const again = await proxy(onLeads(`/a/${TOKEN}`))
    expect(again.headers.get('content-security-policy')).not.toBe(csp)
  })

  it('ouvre la politique de confidentialite des prospects sur cette adresse seulement', async () => {
    for (const path of ['/confidentialite', '/confidentialite/']) {
      expect(passesThrough(await proxy(onLeads(path))), path).toBe(true)
    }
    for (const path of ['/confidentialite/x', '/confidentialites', '/confidentialite.json']) {
      expect((await proxy(onLeads(path))).status, path).toBe(401)
    }
    expect((await proxy(request('/confidentialite'))).status).toBe(401)
  })

  it('compte ces pages par adresse IP', async () => {
    const from = (ip: string) => onLeads(`/a/${TOKEN}`, { headers: { 'x-real-ip': ip } })
    for (let i = 0; i < 30; i++) expect(passesThrough(await proxy(from('203.0.113.9')))).toBe(true)
    const refused = await proxy(from('203.0.113.9'))
    expect(refused.status).toBe(429)
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(passesThrough(await proxy(from('203.0.113.10')))).toBe(true)
  })

  it('reste fermee sans secret configure, pages publiques comprises', async () => {
    vi.stubEnv('APP_ACCESS_SECRET', '')
    expect((await proxy(onLeads(`/a/${TOKEN}`))).status).toBe(503)
    expect((await proxy(onLeads('/api/leads/brevo', { method: 'POST' }))).status).toBe(503)
  })

  it('laisse Brevo poster ses retours sans le secret de la console, sur cette adresse et ce chemin seulement', async () => {
    const response = await proxy(onLeads('/api/leads/brevo', { method: 'POST', headers: { authorization: 'Bearer autre-chose' } }))
    expect(passesThrough(response)).toBe(true)
    for (const path of ['/api/leads/brevo/', '/api/leads/brevo/x', '/api/leads/brevox', '/api/leads/messages', '/api/leads/envoi']) {
      expect((await proxy(onLeads(path, { method: 'POST' }))).status, path).toBe(401)
    }
    expect((await proxy(request('/api/leads/brevo', { method: 'POST' }))).status).toBe(401)
  })

  it('compte les retours de Brevo a part des pages des prospects', async () => {
    const from = (path: string, method = 'GET') => onLeads(path, { method, headers: { 'x-real-ip': '203.0.113.20' } })
    for (let i = 0; i < 120; i++) expect(passesThrough(await proxy(from('/api/leads/brevo', 'POST')))).toBe(true)
    expect((await proxy(from('/api/leads/brevo', 'POST'))).status).toBe(429)
    expect(passesThrough(await proxy(from(`/a/${TOKEN}`)))).toBe(true)
  })
})

describe('chemins que la porte ne voit pas (matcher)', () => {
  const gated = (path: string) => unstable_doesMiddlewareMatch({ config, url: path })

  it("laisse l'icone de l'onglet hors de la porte : sinon le navigateur demande un mot de passe au client", () => {
    for (const path of ['/icon.svg', '/icon.svg?icon.36085c4d.svg', '/favicon.ico']) {
      expect(gated(path), path).toBe(false)
    }
  })

  it('garde tout chemin qui ressemble seulement a une icone', () => {
    for (const path of ['/icon.svgx', '/icon.svg/x', '/sites/icon.svg', '/api/icon.svg', '/dashboard', '/espace/connexion']) {
      expect(gated(path), path).toBe(true)
    }
  })
})
