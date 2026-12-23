// ─────────────────────────────────────────────────────────────────────────────
// La fiche de recherche d'une page (SERP-1, SERP-4 ; docs/cadrage.md § 3.10)
// SEO Engine - Ce que Google et Bing montrent sur le mot-clé d'une page, réduit
// à ce que le rédacteur doit traiter.
// ─────────────────────────────────────────────────────────────────────────────
//
// Domaine pur : ni réseau, ni base. `lib/serp/research.ts` lit les moteurs et
// les concurrents, puis passe ici ce qu'il a obtenu ; tout ce qui décide (quelle
// requête, quelles questions, combien) vit dans ce fichier et se teste seul.

import { normalizeForMatch } from '../text/text-utils'

export type SearchEngine = 'google' | 'bing'

/**
 * Ce que la consigne de rédaction reçoit au plus (§ 3.10). Au-delà, le bloc
 * pèse plus lourd que le brief lui-même et le rédacteur saupoudre au lieu de
 * traiter.
 */
export const RESEARCH_LIMITS = {
  questions: 6,
  /** Lues avant le tri (`lib/serp/question-filter.ts`) : une écartée laisse sa place à la suivante. */
  questionPool: 12,
  relatedSearches: 8,
  vocabulary: 15,
  suggestions: 8,
  commonSections: 8,
} as const

/** Une page de résultats lue, telle que le moteur l'a montrée. */
export interface EngineReading {
  engine: SearchEngine
  /** ISO. La date de la lecture réelle : une lecture en cache garde la sienne. */
  fetchedAt: string
  /** « Autres questions posées », dans l'ordre du moteur. */
  questions: string[]
  relatedSearches: string[]
  /** Les dix premiers résultats organiques. */
  topResults: Array<{ position: number; title: string; url: string }>
}

export interface ResearchQuestion {
  text: string
  engine: SearchEngine
}

/** Pourquoi une question posée n'arrive pas au rédacteur (R7). */
export const SET_ASIDE_REASONS = ['hors-sujet', 'hors-offre', 'marque'] as const

export interface SetAsideQuestion extends ResearchQuestion {
  reason: (typeof SET_ASIDE_REASONS)[number]
}

/** Une source qui n'a pas répondu, et pourquoi — l'écran et le journal le disent. */
export interface ResearchFailure {
  source: SearchEngine | 'suggestions' | 'concurrents'
  cause: string
}

export interface CompetitorReading {
  url: string
  position: number
  /** Mots du texte principal (GEN-3). */
  words: number
}

/**
 * La fiche, rangée dans `generations.page_payload.searchResearch` (décision 39) :
 * la page garde la preuve de ce qu'on lui a demandé.
 */
export interface SearchResearch {
  /** La requête lue : le mot-clé de la page, dans sa ville. */
  query: string
  /** ISO. */
  readAt: string
  google: EngineReading | null
  bing: EngineReading | null
  competitors: CompetitorReading[]
  /** Médiane du texte principal des concurrents mesurés ; null sans mesure. */
  medianWordCount: number | null
  /** Ce que reçoit le rédacteur, plafonné par RESEARCH_LIMITS. */
  questions: ResearchQuestion[]
  /** Posées, mais sans rapport avec la page ou l'offre (R7). Absentes d'une fiche lue avant M5. */
  setAside?: SetAsideQuestion[]
  relatedSearches: string[]
  suggestions: string[]
  vocabulary: string[]
  /**
   * Les sous-titres (H2) que plusieurs concurrents mesurés partagent : ce que
   * la SERP attend d'une page sur ce sujet (TYP-3). Absent d'une fiche lue
   * avant M2c.
   */
  commonSections?: string[]
  failures: ResearchFailure[]
}

// ─── La requête ──────────────────────────────────────────────────────────────

/**
 * Le mot-clé tel que quelqu'un le tape : avec la ville de la page quand il ne
 * la contient pas (même règle que les requêtes racines du plan, mais avec la
 * ville DE LA PAGE, pas la première commune de la campagne). Sans ville (portée
 * nationale), le mot-clé seul.
 */
export function researchQuery(keyword: string, city: string): string {
  const trimmed = (keyword ?? '').trim().replace(/\s+/g, ' ')
  const town = (city ?? '').trim()
  if (!trimmed || !town) return trimmed
  return containsPhrase(trimmed, town) ? trimmed : `${trimmed} ${town}`
}

// ─── Ce qui entre dans la consigne ──────────────────────────────────────────

/**
 * Les questions à traiter : Google d'abord, puis Bing, dédoublonnées sans casse
 * ni accents. Une question qui nomme une autre commune de la campagne est
 * retirée : elle appartient à la page de cette commune, et la traiter ici
 * mettrait deux pages du même site en concurrence.
 */
export function pickQuestions(
  google: readonly string[],
  bing: readonly string[],
  otherCities: readonly string[],
  limit: number = RESEARCH_LIMITS.questions
): ResearchQuestion[] {
  const tagged: ResearchQuestion[] = [
    ...google.map((text) => ({ text, engine: 'google' as const })),
    ...bing.map((text) => ({ text, engine: 'bing' as const })),
  ]
  const seen = new Set<string>()
  const kept: ResearchQuestion[] = []

  for (const question of tagged) {
    const text = cleanLine(question.text)
    const key = normalizeForMatch(text)
    if (!key || seen.has(key) || namesAnyOf(text, otherCities)) continue
    seen.add(key)
    kept.push({ text, engine: question.engine })
    if (kept.length >= limit) break
  }

  return kept
}

export interface PhraseFilter {
  /** La requête de la page : jamais rendue à elle-même. */
  query: string
  /** La ville de la page ; vide pour une campagne nationale. */
  city: string
  /** Communes et département de la campagne, ville de la page comprise. */
  places: readonly string[]
  /** Les autres communes de la campagne (`otherCitiesOf`). */
  otherCities: readonly string[]
  limit: number
  /** Déjà donnés au rédacteur sous un autre titre : les suggestions qui répètent une recherche associée. */
  alreadyGiven?: readonly string[]
}

/**
 * Recherches associées ou suggestions de saisie, sources dans l'ordre donné,
 * dédoublonnées, sans la requête elle-même ni une autre commune de la campagne
 * (même raison que pour les questions).
 *
 * Google écrit ses recherches associées avec leurs majuscules : « Couvreur
 * Reims », « Uber Taxi Troyes ». Un mot à majuscule qui n'est ni dans la
 * requête ni un lieu de la campagne nomme une autre ville ou une marque, et la
 * recherche est retirée — sauf si elle nomme aussi la ville de la page
 * (« Tarif taxi Gare de Troyes » reste). Un sigle (« CPAM ») n'est pas un nom.
 */
export function pickPhrases(sources: ReadonlyArray<readonly string[]>, filter: PhraseFilter): string[] {
  const seen = new Set<string>([filter.query, ...(filter.alreadyGiven ?? [])].map(normalizeForMatch))
  const known = new Set(
    [filter.query, ...filter.places].flatMap((text) => normalizeForMatch(text).split(' ')).filter(Boolean)
  )
  const kept: string[] = []

  for (const line of sources.flat()) {
    const text = cleanLine(line)
    const key = normalizeForMatch(text)
    if (!key || seen.has(key) || namesAnyOf(text, filter.otherCities)) continue
    if (namesUnknownProperNoun(text, known) && !(filter.city && containsPhrase(text, filter.city))) continue
    seen.add(key)
    kept.push(text)
    if (kept.length >= filter.limit) break
  }

  return kept
}

/**
 * Les autres communes de la campagne : celles qu'une question ne doit pas
 * nommer sur la page de `city`.
 */
export function otherCitiesOf(communes: readonly string[], city: string): string[] {
  const own = normalizeForMatch(city)
  return communes.filter((commune) => {
    const key = normalizeForMatch(commune)
    return key && key !== own
  })
}

/** Une page de résultats au moins a été lue : la consigne peut parler de questions posées. */
export function serpWasRead(research: Pick<SearchResearch, 'google' | 'bing'>): boolean {
  return research.google !== null || research.bing !== null
}

/** La fiche a quelque chose à dire au rédacteur. */
export function hasResearchToShare(
  research: Pick<SearchResearch, 'questions' | 'relatedSearches' | 'suggestions' | 'vocabulary'>
): boolean {
  return (
    research.questions.length > 0 ||
    research.relatedSearches.length > 0 ||
    research.suggestions.length > 0 ||
    research.vocabulary.length > 0
  )
}

// ─── Mesure ──────────────────────────────────────────────────────────────────

/**
 * Médiane, pas moyenne : un pilier de 6 000 mots parmi quatre pages de 900
 * tirerait une moyenne vers une cible qu'aucune page classée n'atteint.
 */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid]
}

// ─── Outils ──────────────────────────────────────────────────────────────────

function cleanLine(text: string): string {
  return (text ?? '').trim().replace(/\s+/g, ' ')
}

function containsPhrase(text: string, phrase: string): boolean {
  const needle = normalizeForMatch(phrase)
  return Boolean(needle) && ` ${normalizeForMatch(text)} `.includes(` ${needle} `)
}

/** Un mot à majuscule initiale, hors premier mot et hors sigle, que `known` ne contient pas. */
function namesUnknownProperNoun(text: string, known: ReadonlySet<string>): boolean {
  const words = text.split(/[\s\-'’]+/).filter(Boolean)
  return words.slice(1).some((word) => {
    const capitalized = word[0] !== word[0].toLowerCase()
    const acronym = word.length >= 2 && word === word.toUpperCase()
    return capitalized && !acronym && !known.has(normalizeForMatch(word))
  })
}

function namesAnyOf(text: string, places: readonly string[]): boolean {
  return places.some((place) => containsPhrase(text, place))
}
