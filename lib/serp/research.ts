// ─────────────────────────────────────────────────────────────────────────────
// La fiche de recherche d'une page (SERP-1 à SERP-3 ; docs/cadrage.md § 3.10)
// SEO Engine - Lue juste avant la rédaction, sur le mot-clé final de la page.
// ─────────────────────────────────────────────────────────────────────────────
//
// Le plan lit Google une fois, sur les requêtes racines de la campagne, pour
// CHOISIR les sujets. Ici on lit, pour la page qui va être écrite et sur SON
// mot-clé : la page de résultats Google, celle de Bing, les suggestions de
// saisie des deux, et le texte principal des 5 premiers concurrents.
//
// Ce service ne lève JAMAIS d'erreur : une page n'est jamais bloquée parce que
// Google ou Bing n'ont pas répondu. Ce qui manque est écrit dans `failures`, et
// la page s'écrit avec ce qui a été lu.

import { readSerpSnapshot, type SerpReading } from './cache'
import { crawlRankingPages, findCommonSections, MEASURED_RESULTS, type CrawledRankingPage } from './evidence'
import { fetchSuggestions, relevantSuggestions } from './suggest'
import { queryTokens } from '@/lib/google/query-match'
import {
  RESEARCH_LIMITS,
  median,
  otherCitiesOf,
  pickPhrases,
  pickQuestions,
  researchQuery,
  type CompetitorReading,
  type EngineReading,
  type ResearchFailure,
  type SearchResearch,
} from '@/src/core/domain/serp/research'
import { topVocabulary } from '@/src/core/domain/serp/vocabulary'
import type { SerpOrganicResult, SerpSnapshot } from './types'

/**
 * Le plus longtemps qu'une page attend une page de résultats, par moteur.
 *
 * SerpApi répond en 2 à 10 secondes, avec des pointes au-delà de 20. Sans
 * plafond, le client attend 60 secondes et réessaie une fois : deux minutes par
 * moteur, prises sur le temps des tentatives de rédaction. À 45 secondes, une
 * lecture qui n'est pas venue ne viendra pas, et la page s'écrit sans elle.
 */
export const RESEARCH_SERP_TIMEOUT_MS = 45_000

export interface ResearchInput {
  /** Le mot-clé final de la page (`target_keyword` du brief). */
  keyword: string
  /** La ville de la page ; vide pour une campagne nationale. */
  city: string
  /** Toutes les communes de la campagne. */
  communes: readonly string[]
  department: string
  /** Le site du client : jamais mesuré comme concurrent de lui-même. */
  siteUrl: string
  businessName: string
}

export async function readSearchResearch(input: ResearchInput): Promise<SearchResearch> {
  const query = researchQuery(input.keyword, input.city)
  const readAt = new Date().toISOString()

  try {
    return await readResearch(query, readAt, input)
  } catch (error) {
    // Rien ici ne devrait lever : chaque source se dégrade d'elle-même. Ce filet
    // existe pour la règle, pas pour un cas connu.
    console.warn('[research] lecture impossible', error)
    return emptyResearch(query, readAt, [
      { source: 'google', cause: 'Lecture impossible (erreur inattendue).' },
    ])
  }
}

async function readResearch(query: string, readAt: string, input: ResearchInput): Promise<SearchResearch> {
  const places = [...input.communes, input.department, input.city].filter(Boolean)
  const otherCities = input.city ? otherCitiesOf(input.communes, input.city) : []
  const excludeHost = hostOf(input.siteUrl) ?? undefined

  // Les suggestions sont gratuites et indépendantes : elles partent tout de suite.
  const suggestionsRead = fetchSuggestions(query)

  // Google d'abord : sa liste de résultats donne les concurrents à mesurer, et
  // la file de SerpApi ne lance qu'une recherche à la fois de toute façon. Bing
  // part ensuite, pendant que les concurrents sont explorés.
  const google = await readEngine(query, 'google')
  const [bing, crawledFromGoogle] = await Promise.all([
    readEngine(query, 'bing'),
    crawl(google.snapshot?.organic ?? [], excludeHost),
  ])
  // Google n'a pas répondu : les premiers résultats de Bing servent de concurrents.
  const crawled = google.snapshot ? crawledFromGoogle : await crawl(bing.snapshot?.organic ?? [], excludeHost)

  const failures: ResearchFailure[] = []
  if (!google.snapshot) failures.push({ source: 'google', cause: google.failure ?? 'Lecture impossible.' })
  if (!bing.snapshot) failures.push({ source: 'bing', cause: bing.failure ?? 'Lecture impossible.' })
  const listed = (google.snapshot?.organic.length ?? 0) + (bing.snapshot?.organic.length ?? 0)
  if (listed > 0 && crawled.length === 0) {
    failures.push({ source: 'concurrents', cause: 'Aucune page concurrente lisible (blocage, délai ou page vide).' })
  }

  const googleReading = google.snapshot ? readingOf(google.snapshot) : null
  const bingReading = bing.snapshot ? readingOf(bing.snapshot) : null

  // Jugées sur la requête de la page, comme au plan : Bing répond large.
  const suggestions = relevantSuggestions(
    { ...(await suggestionsRead), query },
    new Set(places.flatMap((place) => queryTokens(place)))
  )

  const phraseFilter = { query, city: input.city, places, otherCities }
  const relatedSearches = pickPhrases([googleReading?.relatedSearches ?? [], bingReading?.relatedSearches ?? []], {
    ...phraseFilter,
    limit: RESEARCH_LIMITS.relatedSearches,
  })

  const competitors: CompetitorReading[] = crawled.map((page) => ({
    url: page.measurement.url,
    position: page.measurement.position,
    words: page.measurement.wordCount,
  }))

  return {
    query,
    readAt,
    google: googleReading,
    bing: bingReading,
    competitors,
    medianWordCount: median(competitors.map((c) => c.words).filter((words) => words > 0)),
    questions: pickQuestions(googleReading?.questions ?? [], bingReading?.questions ?? [], otherCities),
    relatedSearches,
    suggestions: pickPhrases([suggestions.google, suggestions.bing], {
      ...phraseFilter,
      limit: RESEARCH_LIMITS.suggestions,
      alreadyGiven: relatedSearches,
    }),
    vocabulary: topVocabulary(
      crawled.map((page) => page.mainText ?? ''),
      { places, brands: [input.businessName], query },
      RESEARCH_LIMITS.vocabulary
    ),
    commonSections: findCommonSections(crawled.map((page) => page.measurement)).slice(0, RESEARCH_LIMITS.commonSections),
    failures,
  }
}

function readEngine(query: string, engine: 'google' | 'bing'): Promise<SerpReading> {
  return readSerpSnapshot(query, { engine, signal: AbortSignal.timeout(RESEARCH_SERP_TIMEOUT_MS) })
}

function crawl(organic: readonly SerpOrganicResult[], excludeHost: string | undefined): Promise<CrawledRankingPage[]> {
  if (organic.length === 0) return Promise.resolve([])
  return crawlRankingPages(organic, { excludeHost, limit: MEASURED_RESULTS, keepMainText: true })
}

function readingOf(snapshot: SerpSnapshot): EngineReading {
  return {
    engine: snapshot.engine,
    fetchedAt: snapshot.fetchedAt,
    questions: snapshot.peopleAlsoAsk,
    relatedSearches: snapshot.relatedSearches,
    topResults: snapshot.organic.slice(0, 10).map(({ position, title, url }) => ({ position, title, url })),
  }
}

function emptyResearch(query: string, readAt: string, failures: ResearchFailure[]): SearchResearch {
  return {
    query,
    readAt,
    google: null,
    bing: null,
    competitors: [],
    medianWordCount: null,
    questions: [],
    relatedSearches: [],
    suggestions: [],
    vocabulary: [],
    commonSections: [],
    failures,
  }
}

function hostOf(siteUrl: string): string | null {
  if (!siteUrl) return null
  try {
    return new URL(siteUrl).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}
