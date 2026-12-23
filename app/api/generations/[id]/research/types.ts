// ─────────────────────────────────────────────────────────────────────────────
// Shape of GET /api/generations/[id]/research (SERP-7)
// ─────────────────────────────────────────────────────────────────────────────
//
// Types only, like app/api/generate/feed-types.ts: the publication rows are
// client components and import this module, which must pull in nothing at run
// time.
//
// The sheet is what the writer was given, reshaped for a person: no top-ten
// list of URLs (the page was never asked to copy them), and each engine says
// whether it was read rather than leaving an empty list to be guessed at.

import type { CoverageCheck } from '@/src/core/domain/serp/coverage'
import type { ResearchQuestion, SearchEngine, SetAsideQuestion } from '@/src/core/domain/serp/research'

export interface ResearchEngineView {
  engine: SearchEngine
  /** When this engine was read; null when it could not be, and `cause` says why. */
  fetchedAt: string | null
  cause: string | null
}

export interface ResearchSheetView {
  /** The query read: the page's keyword, with its town. */
  query: string
  readAt: string
  /** Google, and Bing when it had to stand in for it. */
  engines: ResearchEngineView[]
  questions: ResearchQuestion[]
  /** Asked on Google, but not about this page or this business: never given to the writer. */
  setAside: SetAsideQuestion[]
  relatedSearches: string[]
  suggestions: string[]
  vocabulary: string[]
  /** Median length of the competing pages that could be read; null when none could. */
  medianWordCount: number | null
  competitorCount: number
  /** What else could not be read (suggestions, competitors), already phrased. */
  otherFailures: string[]
}

export interface ResearchResponse {
  /** Null on a page written before L12a, or whose stored sheet is unreadable. */
  sheet: ResearchSheetView | null
  /** Null on a page written before L12b, or whose research found no question. */
  coverage: CoverageCheck | null
}
