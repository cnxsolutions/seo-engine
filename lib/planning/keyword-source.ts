// ─────────────────────────────────────────────────────────────────────────────
// La provenance d'un mot-cle — M2, TYP-7 (garde interimaire jusqu'a M5)
// SEO Engine - Planning
// docs/cadrage-mots-cles.md § 3 (TYP)
// ─────────────────────────────────────────────────────────────────────────────
//
// Le planificateur ecrivait des mots-cles « plausibles » : une phrase que
// personne ne tape fait une page que personne ne lit. Jusqu'a ce que le plan
// parte des sujets valides avec leurs volumes (M5), il ne retient plus un
// mot-cle que s'il vient d'une recherche reelle :
//  - une suggestion de saisie de Google ou de Bing, lue pour le plan ;
//  - une recherche associee de Google, lue sur une SERP du plan ;
//  - une requete Search Console sur laquelle le site est vu sans page dediee ;
//  - une demande du client.
// Sinon le creneau est saute, motif ecrit. Une graine que le moteur a deja
// prise dans une recherche reelle (le sujet de remplacement, L13) compte
// elle-meme comme source.
//
// « Le meme mot-cle » au sens des autres gardes du plan (keywordsAreEquivalent) :
// casse, accents, mots vides et communes de la campagne mis de cote, un mot de
// plus ou de moins sur un mot-cle long ; deux villes differentes ne sont jamais
// la meme requete.
//
// PURETE. Ni base, ni reseau, ni modele : comme distinct-angle.ts, chaque regle
// se teste sur des litteraux.

import type { GscPlanningSignals } from '@/lib/google/performance'
import type { SerpEvidence } from '@/lib/serp/types'
import type { QuerySuggestions } from '@/lib/serp/suggest'
import { keywordsAreEquivalent } from './distinct-angle'

export type KeywordSourceKind = 'suggestion' | 'recherche-associee' | 'search-console' | 'demande' | 'graine-reelle'

export interface RealQuery {
  query: string
  source: KeywordSourceKind
}

/** Ce que l'ecran du plan lit dans le motif du brief. */
export const KEYWORD_SOURCE_LABELS: Readonly<Record<KeywordSourceKind, string>> = {
  suggestion: 'suggestion de Google ou Bing',
  'recherche-associee': 'recherche associée de Google',
  'search-console': 'requête Search Console',
  demande: 'demande du client',
  'graine-reelle': 'requête réelle reprise pour ce créneau',
}

/** Toutes les recherches reelles que le plan a lues, dedoublonnees, la premiere source gardee. */
export function realQueriesOf(input: {
  suggestions: readonly QuerySuggestions[]
  serpEvidence: readonly SerpEvidence[]
  signals: GscPlanningSignals | null
}): RealQuery[] {
  const all: RealQuery[] = [
    ...input.suggestions.flatMap((entry) =>
      [...entry.google, ...entry.bing].map((query) => ({ query, source: 'suggestion' as const }))
    ),
    ...input.serpEvidence.flatMap((entry) =>
      entry.relatedSearches.map((query) => ({ query, source: 'recherche-associee' as const }))
    ),
    ...(input.signals?.emergingQueries ?? []).map((entry) => ({ query: entry.query, source: 'search-console' as const })),
  ]

  const seen = new Set<string>()
  return all.filter((entry) => {
    const key = entry.query.trim().toLowerCase()
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export interface KeywordSourceInput {
  /** Le mot-cle tel que la page le portera, dans sa commune (keywordInContext). */
  keyword: string
  /** Le creneau porte une demande du client : son mot-cle est la source. */
  fromClientRequest: boolean
  /** La graine du creneau, quand le moteur l'a deja prise dans une recherche reelle (L13). */
  realSeed: string | null
  queries: readonly RealQuery[]
  cityNames: readonly string[]
}

/** La recherche reelle qui porte ce mot-cle, ou null : le creneau est alors saute. */
export function keywordSourceOf(input: KeywordSourceInput): RealQuery | null {
  if (input.fromClientRequest) return { query: input.keyword, source: 'demande' }
  const pool: RealQuery[] = input.realSeed
    ? [{ query: input.realSeed, source: 'graine-reelle' }, ...input.queries]
    : [...input.queries]
  return pool.find((entry) => keywordsAreEquivalent(input.keyword, entry.query, input.cityNames)) ?? null
}

/** Le motif d'un creneau saute, tel que l'ecran du plan le montre. */
export function unsourcedKeywordReason(keyword: string): string {
  return (
    `Aucune recherche réelle ne porte « ${keyword} » : ni suggestion de Google ou Bing, ni recherche associée, ` +
    "ni requête Search Console, ni demande du client. Aucune page ne s'écrit sur un mot-clé deviné."
  )
}

/** Le motif quand le plan n'a lu aucune recherche : dit avant toute depense. */
export const NO_REAL_QUERY_REASON =
  "Aucune recherche réelle n'a pu être lue pour ce plan (suggestions de Google et Bing, recherches associées, " +
  "Search Console) : ce créneau n'a pas de mot-clé avéré, aucune page ne s'écrit sur un mot-clé deviné."

/** Ce que le motif du brief retenu dit de sa provenance. */
export function keywordSourceNote(source: RealQuery): string {
  return `Mot-clé avéré : ${KEYWORD_SOURCE_LABELS[source.source]} « ${source.query} ».`
}
