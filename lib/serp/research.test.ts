// La fiche de recherche d'une page (SERP-1 à SERP-3) : ce qu'elle lit, ce
// qu'elle garde, et qu'elle ne lève jamais d'erreur (§ 3.10).

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SerpReading } from './cache'
import type { CrawledRankingPage } from './evidence'
import type { SerpSnapshot } from './types'

const readSerpSnapshot = vi.hoisted(() => vi.fn())
const crawlRankingPages = vi.hoisted(() => vi.fn())
const fetchSuggestions = vi.hoisted(() => vi.fn())
const sortQuestions = vi.hoisted(() => vi.fn())

vi.mock('./cache', () => ({ readSerpSnapshot }))
vi.mock('./question-filter', () => ({ sortQuestions }))
vi.mock('./evidence', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./evidence')>()),
  crawlRankingPages,
}))
vi.mock('./suggest', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./suggest')>()),
  fetchSuggestions,
}))

const { readSearchResearch } = await import('./research')

const input = {
  keyword: 'plombier urgence',
  city: 'Troyes',
  communes: ['Troyes', 'Sainte-Savine'],
  department: 'Aube',
  siteUrl: 'https://www.plomberie-dupont.fr',
  businessName: 'Plomberie Dupont',
  businessType: 'plombier',
  offer: null,
}

function snapshot(engine: 'google' | 'bing', overrides: Partial<SerpSnapshot> = {}): SerpReading {
  return {
    failure: null,
    snapshot: {
      query: 'plombier urgence troyes',
      engine,
      fetchedAt: '2026-12-08T07:00:00.000Z',
      fromCache: false,
      blocked: null,
      organic: [
        { position: 1, url: `https://${engine}-un.example/`, host: `${engine}-un.example`, title: 'Un' },
        { position: 2, url: `https://${engine}-deux.example/`, host: `${engine}-deux.example`, title: 'Deux' },
      ],
      peopleAlsoAsk: [],
      relatedSearches: [],
      ...overrides,
    },
  }
}

function crawled(url: string, words: number): CrawledRankingPage {
  return {
    measurement: { url, host: new URL(url).host, position: 1, wordCount: words, title: '', h1: '', h2s: [], hasFaq: false, hasSchema: false },
    mainText: null,
  }
}

beforeEach(() => {
  readSerpSnapshot.mockReset()
  crawlRankingPages.mockReset()
  fetchSuggestions.mockReset()
  fetchSuggestions.mockResolvedValue({ query: '', google: [], bing: [], fetchedAt: '' })
  sortQuestions.mockReset()
  sortQuestions.mockImplementation(async (questions: unknown[]) => ({ kept: questions, setAside: [] }))
})

describe('readSearchResearch', () => {
  it('lit Google sur le mot-clé de la page dans sa ville, et garde ce qui concerne la page', async () => {
    readSerpSnapshot.mockResolvedValue(
      snapshot('google', {
        peopleAlsoAsk: ['Combien coûte un plombier en urgence ?', 'Quel plombier à Sainte-Savine ?', 'Un plombier vient-il la nuit ?'],
        relatedSearches: ['plombier urgence troyes dimanche', 'débouchage urgent troyes'],
      })
    )
    crawlRankingPages.mockResolvedValue([crawled('https://google-un.example/', 900), crawled('https://google-deux.example/', 1300)])
    fetchSuggestions.mockResolvedValue({
      query: 'plombier urgence Troyes',
      google: ['plombier urgence troyes pas cher'],
      bing: ['logo ville de troyes'],
      fetchedAt: '',
    })

    const research = await readSearchResearch(input)

    // Bing coûterait une recherche SerpApi de plus pour rien : Google a répondu (décision 10).
    expect(readSerpSnapshot).toHaveBeenCalledTimes(1)
    expect(readSerpSnapshot).toHaveBeenCalledWith('plombier urgence Troyes', expect.objectContaining({ engine: 'google' }))
    expect(research.query).toBe('plombier urgence Troyes')
    // L'autre commune de la campagne est retirée : la question revient à sa page.
    expect(research.questions).toEqual([
      { text: 'Combien coûte un plombier en urgence ?', engine: 'google' },
      { text: 'Un plombier vient-il la nuit ?', engine: 'google' },
    ])
    expect(research.relatedSearches).toEqual(['plombier urgence troyes dimanche', 'débouchage urgent troyes'])
    // Bing répond large : une suggestion sans rapport avec la requête est écartée.
    expect(research.suggestions).toEqual(['plombier urgence troyes pas cher'])
    expect(research.google?.topResults).toHaveLength(2)
    expect(research.bing).toBeNull()
    // Les concurrents viennent de Google, sans le site du client, texte gardé pour le vocabulaire.
    expect(crawlRankingPages).toHaveBeenCalledWith(
      snapshot('google').snapshot?.organic,
      expect.objectContaining({ excludeHost: 'plomberie-dupont.fr', keepMainText: true })
    )
    expect(research.competitors).toEqual([
      { url: 'https://google-un.example/', position: 1, words: 900 },
      { url: 'https://google-deux.example/', position: 1, words: 1300 },
    ])
    expect(research.medianWordCount).toBe(1100)
    expect(research.failures).toEqual([])
  })

  it('trie les questions contre la page et l’offre : une écartée laisse sa place, et reste sur la fiche', async () => {
    const texts = Array.from({ length: 8 }, (_, index) => `Question ${index + 1} ?`)
    readSerpSnapshot.mockResolvedValue(snapshot('google', { peopleAlsoAsk: texts }))
    crawlRankingPages.mockResolvedValue([])
    sortQuestions.mockImplementation(async (questions: Array<{ text: string }>) => ({
      kept: questions.slice(1),
      setAside: [{ ...questions[0], reason: 'hors-sujet' }],
    }))
    const offer = { services: [], exclusions: [] }

    const research = await readSearchResearch({ ...input, offer })

    expect(sortQuestions.mock.calls[0][0]).toHaveLength(8)
    expect(sortQuestions.mock.calls[0][1]).toEqual({
      query: 'plombier urgence Troyes', places: ['Troyes', 'Sainte-Savine', 'Aube', 'Troyes'], businessName: 'Plomberie Dupont', businessType: 'plombier', offer,
    })
    expect(research.questions.map((question) => question.text)).toEqual(texts.slice(1, 7))
    expect(research.setAside).toEqual([{ text: 'Question 1 ?', engine: 'google', reason: 'hors-sujet' }])
  })

  it('sans clé SerpApi : aucune page de résultats, la cause est gardée, les suggestions restent', async () => {
    readSerpSnapshot.mockResolvedValue({ snapshot: null, failure: 'Clé SerpApi absente (Paramètres) : aucune page de résultats n’est lue.' })
    fetchSuggestions.mockResolvedValue({ query: '', google: ['plombier urgence troyes 24h'], bing: [], fetchedAt: '' })

    const research = await readSearchResearch(input)

    expect(research.google).toBeNull()
    expect(research.bing).toBeNull()
    expect(research.questions).toEqual([])
    expect(research.medianWordCount).toBeNull()
    expect(research.suggestions).toEqual(['plombier urgence troyes 24h'])
    expect(research.failures).toEqual([
      { source: 'google', cause: 'Clé SerpApi absente (Paramètres) : aucune page de résultats n’est lue.' },
      { source: 'bing', cause: 'Clé SerpApi absente (Paramètres) : aucune page de résultats n’est lue.' },
    ])
    expect(crawlRankingPages).not.toHaveBeenCalled()
  })

  it('Google muet, Bing lu : la fiche se fait avec Bing, ses premiers résultats servent de concurrents', async () => {
    readSerpSnapshot.mockImplementation(async (_query: string, opts: { engine: 'google' | 'bing' }) =>
      opts.engine === 'google' ? { snapshot: null, failure: 'Quota SerpApi épuisé.' } : snapshot('bing', { peopleAlsoAsk: ['Une question ?'] })
    )
    crawlRankingPages.mockResolvedValue([])

    const research = await readSearchResearch(input)

    expect(research.questions).toEqual([{ text: 'Une question ?', engine: 'bing' }])
    expect(crawlRankingPages).toHaveBeenLastCalledWith(snapshot('bing').snapshot?.organic, expect.anything())
    expect(research.failures).toEqual([
      { source: 'google', cause: 'Quota SerpApi épuisé.' },
      { source: 'concurrents', cause: expect.stringContaining('Aucune page concurrente lisible') },
    ])
  })

  it('ne lève jamais : une panne inattendue rend une fiche vide qui le dit', async () => {
    readSerpSnapshot.mockRejectedValue(new Error('boom'))

    const research = await readSearchResearch(input)

    expect(research.questions).toEqual([])
    expect(research.failures).toEqual([{ source: 'google', cause: 'Lecture impossible (erreur inattendue).' }])
  })

  it('campagne nationale : le mot-clé seul, aucune commune écartée', async () => {
    readSerpSnapshot.mockResolvedValue(snapshot('google', { peopleAlsoAsk: ['Quel logiciel choisir à Lyon ?'] }))
    crawlRankingPages.mockResolvedValue([])

    const research = await readSearchResearch({ ...input, keyword: 'logiciel de réservation', city: '', communes: [], department: '' })

    expect(research.query).toBe('logiciel de réservation')
    expect(research.questions.map((q) => q.text)).toEqual(['Quel logiciel choisir à Lyon ?'])
  })
})
