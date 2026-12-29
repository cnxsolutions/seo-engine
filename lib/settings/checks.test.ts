import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OutgoingEmail } from '@/lib/email/templates'
import { runCheck, type CheckDeps } from './checks'

function deps(response: Response | (() => never), env: Record<string, string> = { NODE_ENV: 'development' }) {
  const sent: OutgoingEmail[] = []
  const fetchStub = vi.fn(async () => (typeof response === 'function' ? response() : response))
  const given: CheckDeps = {
    fetch: fetchStub as unknown as typeof fetch,
    mailer: () => ({ send: async (email) => { sent.push(email) } }),
    env,
  }
  return { given, sent, fetchStub }
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('runCheck — OpenAI', () => {
  it('distingue une clé valide, refusée, et sans crédit', async () => {
    expect(await runCheck('openai', { apiKey: 'sk-x' }, deps(json(200, {})).given)).toEqual({ ok: true, message: 'Clé valide, crédit disponible.' })
    expect(await runCheck('openai', { apiKey: 'sk-x' }, deps(json(401, {})).given)).toMatchObject({ ok: false, message: 'Clé refusée par OpenAI.' })
    for (const error of [
      { type: 'insufficient_quota', code: 'credit_balance_exhausted' },
      { code: 'insufficient_quota' },
    ]) {
      const noCredit = await runCheck('openai', { apiKey: 'sk-x' }, deps(json(429, { error })).given)
      expect(noCredit).toMatchObject({ ok: false, message: expect.stringContaining('crédit OpenAI est épuisé') })
    }
    const limited = await runCheck('openai', { apiKey: 'sk-x' }, deps(json(429, { error: { type: 'requests', code: 'rate_limit_exceeded' } })).given)
    expect(limited).toMatchObject({ ok: false, message: expect.stringContaining('limite les requêtes') })
  })

  it('demande un seul jeton, avec la clé saisie', async () => {
    const { given, fetchStub } = deps(json(200, {}))
    await runCheck('openai', { apiKey: 'sk-saisie' }, given)
    const [url, init] = fetchStub.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.openai.com/v1/chat/completions')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-saisie')
    expect(JSON.parse(String(init.body))).toMatchObject({ max_completion_tokens: 1 })
  })
})

describe('runCheck — Anthropic', () => {
  it('reconnaît un crédit épuisé', async () => {
    const result = await runCheck('anthropic', { apiKey: 'sk-ant-x' }, deps(json(400, { error: { message: 'Your credit balance is too low to access the Anthropic API.' } })).given)
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('crédit Anthropic est épuisé') })
  })

  it('dit un service injoignable sans planter', async () => {
    const result = await runCheck('anthropic', { apiKey: 'sk-ant-x' }, deps(() => { throw new Error('ECONNRESET') }).given)
    expect(result).toEqual({ ok: false, message: 'Service injoignable : ECONNRESET' })
  })
})

describe('runCheck — e-mails', () => {
  const local = { host: '127.0.0.1', port: 54325, secure: false, operatorEmail: 'cnx@cnx.test' }

  it('envoie l’e-mail de test à l’adresse de CNX', async () => {
    const { given, sent } = deps(json(200, {}))
    expect(await runCheck('email', local, given)).toMatchObject({ ok: true, message: expect.stringContaining('cnx@cnx.test') })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: 'cnx@cnx.test', subject: 'E-mail de test du moteur SEO' })
  })

  it('exige l’adresse de CNX, et garde la règle du local', async () => {
    expect(await runCheck('email', { ...local, operatorEmail: '' }, deps(json(200, {})).given))
      .toMatchObject({ ok: false, message: expect.stringContaining('Adresse de CNX') })
    const elsewhere = await runCheck('email', { ...local, host: 'smtp.cnx-solutions.fr' }, deps(json(200, {})).given)
    expect(elsewhere).toMatchObject({ ok: false, message: expect.stringContaining('Hors production') })
  })
})

describe('runCheck — SerpApi et Google', () => {
  it('donne les recherches restantes', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { plan_name: 'Developer', total_searches_left: 4200 })))
    expect(await runCheck('serpapi', { apiKey: 'cle-serp' }, deps(json(200, {})).given))
      .toEqual({ ok: true, message: 'Clé valide : 4200 recherches restantes (offre Developer).' })
  })

  it('refuse ce qui n’est pas un compte de service', async () => {
    expect(await runCheck('google_indexing', { credentials: '{}' }, deps(json(200, {})).given))
      .toEqual({ ok: false, message: 'Ce n’est pas la clé JSON d’un compte de service Google.' })
  })
})

describe('runCheck — Prospection', () => {
  it('essaie la clé Sirene saisie auprès de l’Insee', async () => {
    const { given, fetchStub } = deps(json(200, {}))
    expect(await runCheck('prospection', { enabled: false, sireneKey: 'cle-saisie' }, given)).toEqual({ ok: true, message: 'Clé acceptée par l’Insee.' })
    const [url, init] = fetchStub.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.insee.fr/api-sirene/3.11/informations')
    expect((init.headers as Record<string, string>)['X-INSEE-Api-Key-Integration']).toBe('cle-saisie')
    expect(await runCheck('prospection', { enabled: true, sireneKey: 'cle-saisie' }, deps(json(401, {})).given)).toMatchObject({ ok: false })
  })
})

describe('runCheck — envoi de la prospection', () => {
  const values = { host: '127.0.0.1', port: 54325, secure: false, user: 'compte', password: 'cle', from: '', webhookSecret: 'x'.repeat(24), signatureName: 'Camille', signaturePhone: '0123456789' }

  it('envoie a l expediteur, la boite des reponses, l e-mail qu un prospect recoit, signe', async () => {
    const { given, sent } = deps(json(200, {}))
    expect(await runCheck('prospection_email', values, given)).toMatchObject({ ok: true, message: expect.stringContaining('contact@cnx-solutions.fr') })
    expect(sent[0].to).toBe('contact@cnx-solutions.fr')
    expect(sent[0].subject).toMatch(/^\[Exemple\]/)
    expect(sent[0].html).toContain('01 23 45 67 89')
    expect(sent[0].html).toMatch(/href="http:\/\/leads\.localhost:\d+\/confidentialite"/)
  })

  it('demande la signature avant d envoyer', async () => {
    const { given, sent } = deps(json(200, {}))
    expect(await runCheck('prospection_email', { ...values, signaturePhone: '' }, given)).toMatchObject({ ok: false, message: expect.stringContaining('Signature : téléphone') })
    expect(sent).toHaveLength(0)
  })

  it('refuse, hors production, un autre serveur que celui du poste', async () => {
    const { given, sent } = deps(json(200, {}))
    expect(await runCheck('prospection_email', { ...values, host: 'smtp-relay.brevo.com' }, given)).toMatchObject({ ok: false })
    expect(sent).toHaveLength(0)
  })
})
