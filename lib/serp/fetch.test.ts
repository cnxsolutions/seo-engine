// La lecture SerpApi pour Google et Bing (L12a, décision 36), contre des
// réponses écrites dans la forme documentée par SerpApi (lue le 08/12/2026) :
// aucune clé n'existe encore pour en enregistrer de vraies.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/settings/values', () => ({ serpApiKey: async () => 'cle-de-test' }))
vi.mock('./status', () => ({ recordSerpFailure: vi.fn(), recordSerpSuccess: vi.fn() }))

const { buildSearchUrl, fetchSerp, SerpUnavailableError } = await import('./fetch')

const bingPayload = {
  search_metadata: { status: 'Success' },
  organic_results: [
    { position: 1, title: 'Plombier Troyes - Dépannage 7j/7', link: 'https://plombier-troyes.example/?utm_source=bing' },
    { position: 2, title: 'Sans lien' },
    { position: 3, title: 'Annuaire des plombiers', link: 'https://annuaire.example/plombiers/troyes' },
  ],
  related_questions: [
    { question: 'Quel est le tarif horaire d’un plombier ?', link: 'https://bing.com/x' },
    { question: '  ' },
  ],
  related_searches: [
    { query: 'plombier troyes pas cher', link: 'https://www.bing.com/search?q=plombier+troyes+pas+cher' },
    { query: 'plombier sainte-savine' },
  ],
}

let requested: string[] = []

beforeEach(() => {
  requested = []
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function answer(body: unknown, status = 200) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    requested.push(url)
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }))
}

describe('buildSearchUrl', () => {
  it('Bing : son marché (fr-FR), sans paramètre de Google', () => {
    const url = buildSearchUrl('bing', 'plombier troyes')
    expect(url.searchParams.get('engine')).toBe('bing')
    expect(url.searchParams.get('q')).toBe('plombier troyes')
    expect(url.searchParams.get('mkt')).toBe('fr-FR')
    // `cc` est interdit avec `mkt` ; `num`, `hl`, `gl` ne sont pas des paramètres de Bing.
    for (const absent of ['cc', 'num', 'hl', 'gl']) expect(url.searchParams.has(absent)).toBe(false)
  })

  it('Google : langue, pays et dix résultats, comme avant', () => {
    const url = buildSearchUrl('google', 'plombier troyes')
    expect(url.searchParams.get('engine')).toBe('google')
    expect(url.searchParams.get('hl')).toBe('fr')
    expect(url.searchParams.get('gl')).toBe('fr')
    expect(url.searchParams.get('num')).toBe('10')
  })
})

describe('fetchSerp sur Bing', () => {
  it('lit les résultats, les questions et les recherches associées', async () => {
    answer(bingPayload)
    const result = await fetchSerp('plombier troyes', { engine: 'bing' })

    expect(new URL(requested[0]).searchParams.get('engine')).toBe('bing')
    expect(result.organic).toEqual([
      { position: 1, url: 'https://plombier-troyes.example/', host: 'plombier-troyes.example', title: 'Plombier Troyes - Dépannage 7j/7' },
      { position: 2, url: 'https://annuaire.example/plombiers/troyes', host: 'annuaire.example', title: 'Annuaire des plombiers' },
    ])
    expect(result.peopleAlsoAsk).toEqual(['Quel est le tarif horaire d’un plombier ?'])
    expect(result.relatedSearches).toEqual(['plombier troyes pas cher', 'plombier sainte-savine'])
  })

  it('une réponse sans résultat organique est une erreur nommée, pas « aucune concurrence »', async () => {
    answer({ search_metadata: { status: 'Success' }, organic_results: [] })
    await expect(fetchSerp('plombier troyes', { engine: 'bing' })).rejects.toMatchObject({
      kind: 'empty',
      message: expect.stringContaining('Bing'),
    })
  })

  it('un quota épuisé reste une erreur de quota', async () => {
    answer({ error: 'Your account has run out of searches.' }, 429)
    const error = await fetchSerp('plombier troyes', { engine: 'bing' }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(SerpUnavailableError)
    expect((error as InstanceType<typeof SerpUnavailableError>).kind).toBe('quota')
  })
})
