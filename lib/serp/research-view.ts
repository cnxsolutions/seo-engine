// ─────────────────────────────────────────────────────────────────────────────
// La fiche de recherche d'une page, mise en forme pour l'écran (SERP-7)
// ─────────────────────────────────────────────────────────────────────────────
//
// La fiche entière d'UNE page, quand on l'ouvre (lib/pages/read.ts).
//
// Le jsonb ne fait jamais foi : tout passe par les lecteurs du domaine
// (src/core/domain/serp/stored.ts) ou par les mêmes gardes ici.

import { parseStoredCoverage, parseStoredResearch } from '@/src/core/domain/serp/stored'
import type { SearchResearch } from '@/src/core/domain/serp/research'
import type { ResearchEngineView, ResearchResponse, ResearchSheetView } from './research-response'

export function toResearchResponse(raw: { research: unknown; coverage: unknown }): ResearchResponse {
  const research = parseStoredResearch(raw.research)
  const coverage = parseStoredCoverage(raw.coverage)
  return {
    sheet: research ? toResearchSheetView(research) : null,
    coverage: coverage && coverage.total > 0 ? coverage : null,
  }
}

export function toResearchSheetView(research: SearchResearch): ResearchSheetView {
  const causeOf = (source: string): string | null =>
    research.failures.find((failure) => failure.source === source)?.cause ?? null

  return {
    query: research.query,
    readAt: research.readAt,
    engines: ([['google', research.google], ['bing', research.bing]] as const).flatMap(([engine, reading]): ResearchEngineView[] => {
      if (reading) return [{ engine, fetchedAt: reading.fetchedAt || research.readAt, cause: null }]
      const cause = causeOf(engine)
      // Bing n'est demandé que si Google n'a pas répondu : sans lecture ni cause, il n'y a rien à dire de lui.
      if (engine === 'bing' && !cause) return []
      return [{ engine, fetchedAt: null, cause: cause ?? 'Lecture impossible.' }]
    }),
    questions: research.questions,
    setAside: research.setAside ?? [],
    relatedSearches: research.relatedSearches,
    suggestions: research.suggestions,
    vocabulary: research.vocabulary,
    medianWordCount: research.medianWordCount,
    competitorCount: research.competitors.length,
    otherFailures: research.failures
      .filter((failure) => failure.source !== 'google' && failure.source !== 'bing')
      .map((failure) => failure.cause),
  }
}
