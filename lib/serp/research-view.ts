// ─────────────────────────────────────────────────────────────────────────────
// La fiche de recherche d'une page, mise en forme pour l'écran (SERP-7)
// ─────────────────────────────────────────────────────────────────────────────
//
// Deux lectures du même `page_payload`, à deux échelles :
// - `toFeedResearch` : deux chiffres par ligne du flux, lus par des alias
//   PostgREST (app/api/generate/route.ts) pour ne jamais transporter la fiche
//   de soixante pages que personne n'a ouvertes ;
// - `toResearchResponse` : la fiche entière d'UNE page, quand on la déplie.
//
// Le jsonb ne fait jamais foi : tout passe par les lecteurs du domaine
// (src/core/domain/serp/stored.ts) ou par les mêmes gardes ici.

import { parseStoredCoverage, parseStoredResearch } from '@/src/core/domain/serp/stored'
import type { SearchResearch } from '@/src/core/domain/serp/research'
import type { FeedCoverage, FeedResearch } from '@/app/api/generate/feed-types'
import type { ResearchEngineView, ResearchResponse, ResearchSheetView } from '@/app/api/generations/[id]/research/types'

/** Les alias que le flux ajoute à sa projection, tels que PostgREST les rend. */
export interface StoredResearchColumns {
  research_read_at: unknown
  coverage_total: unknown
  coverage_covered: unknown
  coverage_skipped: unknown
  coverage_applies: unknown
  coverage_meets: unknown
}

export function toFeedResearch(row: StoredResearchColumns): FeedResearch | null {
  const readAt = typeof row.research_read_at === 'string' ? row.research_read_at.trim() : ''
  if (!readAt) return null
  return { readAt, coverage: feedCoverage(row) }
}

function feedCoverage(row: StoredResearchColumns): FeedCoverage | null {
  const total = wholeNumber(row.coverage_total)
  const covered = wholeNumber(row.coverage_covered)
  const skipped = wholeNumber(row.coverage_skipped)
  // Des comptes qui ne tiennent pas ensemble ne s'affichent pas : un « 7 sur 6 »
  // ferait douter de tout le reste de l'écran.
  if (total === null || covered === null || skipped === null || total === 0 || covered + skipped > total) return null
  return {
    total,
    covered,
    skipped,
    applies: row.coverage_applies === true,
    meetsThreshold: row.coverage_meets !== false,
  }
}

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

function wholeNumber(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 ? raw : null
}
