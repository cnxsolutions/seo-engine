// ─────────────────────────────────────────────────────────────────────────────
// The first page of Google, for a prospect that sells online (P9f)
// docs/cadrage-leads.md § P9f, rules B5, B6, B10
// ─────────────────────────────────────────────────────────────────────────────
//
// `fetchSerp` takes a page without a result for a failure, and rightly: on a
// client's keyword it is one. Here « nothing » is an answer: asked `site:`, Google
// says it shows no page of a site at all. So it is told apart from a failure,
// which still throws, and which says nothing of the site (B6).
//
// Google's AI answer comes with the page about one time in two; the others would
// cost a search of their own, and are left unread (B10).

import { siteHost } from '@/src/core/domain/leads/site'
import { askSerpApi, buildSearchUrl, mapOrganic, SerpUnavailableError, type SerpApiOrganic } from './fetch'
import type { SerpOrganicResult } from './types'

export interface FirstPage {
  /** Empty: Google answered that it shows nothing. */
  results: SerpOrganicResult[]
  /** Null: Google shows no AI answer. `hosts`: the sites it links to; null when reading it takes another search. */
  ai: { hosts: string[] | null } | null
}

/** What SerpApi writes for a page Google returned with nothing on it (read on 31/12/2026). */
const NOTHING_SHOWN = 'Fully empty'

export async function readFirstPage(query: string): Promise<FirstPage> {
  const url = buildSearchUrl('google', query)
  // Without a place, Google answers from wherever the provider's machine is.
  url.searchParams.set('location', 'France')
  url.searchParams.set('google_domain', 'google.fr')
  return firstPageOf(await askSerpApi(url))
}

/** Exported for tests. Throws whatever is neither results nor « nothing ». */
export function firstPageOf(data: Record<string, unknown>): FirstPage {
  const { search_metadata: metadata, search_information: information, ai_overview: overview } = data as {
    search_metadata?: { status?: string }
    search_information?: { organic_results_state?: string }
    ai_overview?: unknown
  }
  const results = mapOrganic((data.organic_results as SerpApiOrganic[] | undefined) ?? [])
  const nothing = metadata?.status === 'Success' && information?.organic_results_state === NOTHING_SHOWN
  if (results.length === 0 && !nothing) {
    throw new SerpUnavailableError(typeof data.error === 'string' ? `SerpApi: ${data.error}` : 'Page de résultats vide ou de forme inattendue.', typeof data.error === 'string' ? 'status' : 'empty')
  }
  return { results, ai: overview ? { hosts: citedHosts(overview) } : null }
}

/** The sites the AI answer links to, in its text or as its sources. */
function citedHosts(overview: unknown): string[] | null {
  if (typeof overview !== 'object' || overview === null || !('text_blocks' in overview)) return null
  const hosts = new Set<string>()
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit)
    if (typeof value !== 'object' || value === null) return
    for (const [key, entry] of Object.entries(value)) {
      if (key === 'link' && typeof entry === 'string' && URL.canParse(entry)) hosts.add(siteHost(new URL(entry).hostname))
      else visit(entry)
    }
  }
  visit(overview)
  return [...hosts]
}
