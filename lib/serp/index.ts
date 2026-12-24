// ─────────────────────────────────────────────────────────────────────────────
// SERP evidence — public API
// SEO Engine - What the writer reads before a page is written.
// ─────────────────────────────────────────────────────────────────────────────
//
// Everything here degrades to null rather than throwing: reading the SERP is
// enrichment, and a page must still be written when it cannot be read.

export { findCommonSections, median, MEASURED_RESULTS } from './evidence'
export { getSerpSnapshot, pruneSerpSnapshots, normalizeQuery, SERP_FRESHNESS_DAYS, SERP_RETENTION_DAYS } from './cache'
export { SerpUnavailableError } from './fetch'
export type {
  SerpOrganicResult,
  SerpParseResult,
  SerpSnapshot,
  RankingPageMeasurement,
} from './types'
