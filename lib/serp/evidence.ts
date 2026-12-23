// ─────────────────────────────────────────────────────────────────────────────
// SERP evidence
// SEO Engine - Turn a result page into measurements a brief can be built on.
// ─────────────────────────────────────────────────────────────────────────────
//
// Google supplies the LIST of pages that rank. The numbers come from crawling
// those public pages with the site's own crawler — same extractor, so a
// competitor and one of our pages are measured on the same ruler.
//
// That split matters: the list is cheap and fragile, the measurements are the
// part a brief actually needs. "Write 1 500 words because the pages ranking for
// this query average 1 500" is a decision; "write 1 500 words" alone is a guess.

import { crawlPage } from '@/lib/analyzer/crawler'
import { median } from '@/src/core/domain/serp/research'
import type { RankingPageMeasurement, SerpOrganicResult } from './types'

export { median }

/**
 * Ranking pages measured per query.
 *
 * The first few results carry the pattern; positions 8 to 10 mostly add crawl
 * time.
 */
export const MEASURED_RESULTS = 5

/** Pages crawled at once. Distinct hosts, so this is polite to each of them. */
const CRAWL_CONCURRENCY = 3

/** An H2 wording shared by at least this many ranking pages is an expected section. */
const COMMON_SECTION_MIN_OCCURRENCES = 2

export interface CrawledRankingPage {
  measurement: RankingPageMeasurement
  /** The main text, only when asked: held in memory for the vocabulary, never stored. */
  mainText: string | null
}

/**
 * The first `limit` results that are not our own site, crawled and measured.
 * A page that blocks, times out or is not HTML is one missing measurement.
 */
export async function crawlRankingPages(
  organic: readonly SerpOrganicResult[],
  opts: { excludeHost?: string; limit?: number; keepMainText?: boolean } = {}
): Promise<CrawledRankingPage[]> {
  const exclude = opts.excludeHost ? normalizeHost(opts.excludeHost) : null
  const targets = organic
    .filter((r) => !exclude || !normalizeHost(r.host).endsWith(exclude))
    .slice(0, opts.limit ?? MEASURED_RESULTS)

  const measured: CrawledRankingPage[] = []

  for (let i = 0; i < targets.length; i += CRAWL_CONCURRENCY) {
    const batch = targets.slice(i, i + CRAWL_CONCURRENCY)
    const pages = await Promise.all(
      batch.map(async (result): Promise<CrawledRankingPage | null> => {
        const origin = originOf(result.url)
        if (!origin) return null

        const page = await crawlPage(result.url, origin, { keepMainText: opts.keepMainText })
        if (!page) return null

        return {
          measurement: {
            url: result.url,
            host: result.host,
            position: result.position,
            // The main text, not the body: a competitor's menus and footer are
            // not the length its article has (GEN-3).
            wordCount: page.mainWordCount,
            title: page.title || result.title,
            h1: page.h1,
            h2s: page.h2s,
            hasFaq: page.hasFaq,
            hasSchema: page.hasSchema,
          },
          mainText: page.mainText ?? null,
        }
      })
    )

    measured.push(...pages.filter((p): p is CrawledRankingPage => p !== null))
  }

  return measured
}

// ─── Aggregation ────────────────────────────────────────────────────────────────

/**
 * H2 wordings several ranking pages share.
 *
 * Compared on a normalised form (lowercase, no accents, no punctuation) so
 * "Combien ça coûte ?" and "Combien ca coute" count as the same section, while
 * the most readable original wording is what gets returned.
 */
export function findCommonSections(pages: RankingPageMeasurement[]): string[] {
  const groups = new Map<string, { count: number; label: string }>()

  for (const page of pages) {
    // Per page, not per occurrence: a page repeating a heading must not on its
    // own make that heading look common to the SERP.
    for (const heading of new Set(page.h2s.map(normalizeHeading).filter(Boolean))) {
      const original = page.h2s.find((h) => normalizeHeading(h) === heading) ?? heading
      const existing = groups.get(heading)
      if (existing) existing.count += 1
      else groups.set(heading, { count: 1, label: original.trim() })
    }
  }

  return [...groups.values()]
    .filter((g) => g.count >= COMMON_SECTION_MIN_OCCURRENCES)
    .sort((a, b) => b.count - a.count)
    .map((g) => g.label)
    .slice(0, 12)
}

export function normalizeHeading(heading: string): string {
  return heading
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, '')
}

function originOf(url: string): string | null {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}
