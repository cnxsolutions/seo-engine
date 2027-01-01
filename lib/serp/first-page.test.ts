import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/settings/values', () => ({ serpApiKey: async () => 'cle-de-test' }))

const { readFirstPage } = await import('./first-page')

let asked: URL[] = []
afterEach(() => {
  asked = []
  vi.unstubAllGlobals()
})
const answer = (body: unknown, status = 200) =>
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    asked.push(new URL(url))
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }))

const RESULTS = [{ position: 1, title: 'Laques', link: 'https://www.couleurs.test/laque?utm_source=google' }, { position: 2, title: 'Guide', link: 'https://guide.test/laque' }]
const FOUND = { search_metadata: { status: 'Success' }, search_information: { organic_results_state: 'Results for exact spelling' }, organic_results: RESULTS }
/** Ce que SerpApi a vraiment repondu, le 31/12/2026, pour un site que Google ne montre pas. */
const NOTHING = { search_metadata: { status: 'Success' }, search_information: { organic_results_state: 'Fully empty' }, error: "Google hasn't returned any results for this query." }

describe('readFirstPage (P9f)', () => {
  it('demande la page de Google telle qu on la voit en France', async () => {
    answer(FOUND)
    expect(await readFirstPage('laque satinée')).toMatchObject({ results: [{ position: 1, url: 'https://www.couleurs.test/laque' }, { position: 2 }], ai: null })
    expect(Object.fromEntries(asked[0].searchParams)).toMatchObject({ engine: 'google', q: 'laque satinée', gl: 'fr', hl: 'fr', location: 'France', google_domain: 'google.fr' })
  })

  it('« Google ne montre rien » est une reponse, une panne n en est pas une (B6)', async () => {
    answer(NOTHING)
    expect(await readFirstPage('site:inconnu.test')).toEqual({ results: [], ai: null })
    answer({ error: 'Your searches for the month are exhausted.' })
    await expect(readFirstPage('site:inconnu.test')).rejects.toMatchObject({ kind: 'status' })
    answer({ ...FOUND, organic_results: [] })
    await expect(readFirstPage('laque satinée')).rejects.toMatchObject({ kind: 'empty' })
    answer({}, 429)
    await expect(readFirstPage('laque satinée')).rejects.toMatchObject({ kind: 'quota' })
  })

  it('la reponse de l IA : les sites vers lesquels elle renvoie, dans son texte ou ses sources (B10)', async () => {
    answer({ ...FOUND, ai_overview: {
      text_blocks: [{ type: 'list', list: [{ snippet: 'Couleurs', snippet_links: [{ text: 'Couleurs', link: 'https://www.couleurs.test/' }] }] }],
      references: [{ title: 'Guide', link: 'https://guide.test/laque' }, { title: 'Encore', link: 'https://guide.test/autre' }],
    } })
    expect((await readFirstPage('laque satinée')).ai).toEqual({ hosts: ['couleurs.test', 'guide.test'] })
  })

  it('une reponse de l IA a lire par une autre recherche se dit non lue', async () => {
    answer({ ...FOUND, ai_overview: { page_token: 'jeton', serpapi_link: 'https://serpapi.com/search.json?engine=google_ai_overview' } })
    expect((await readFirstPage('laque satinée')).ai).toEqual({ hosts: null })
  })
})
