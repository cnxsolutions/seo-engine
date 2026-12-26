// ─────────────────────────────────────────────────────────────────────────────
// Does the page itself keep Google out? Read before asking Google
// SEO Engine - One light read of the live page, for lib/indexing/request.ts.
// ─────────────────────────────────────────────────────────────────────────────
//
// Google tests the live page before it takes a request, and refuses one that is
// gone or marked noindex. Each of those requests cost a place of the day, and
// came back the next one: carts, legal notices, pages deleted since the crawl.

import { CRAWLER_USER_AGENT, PAGE_MAX_BYTES, parsePage } from '@/lib/analyzer/crawler'
import { guardedFetch } from '@/src/adapters/infrastructure/http/guarded-fetch'
import { keepsGoogleOut } from '@/src/core/domain/indexing/request'

const READ_TIMEOUT_MS = 15_000

/** False when the page cannot be read: that may only be about us, and Google answers for itself. */
export async function isClosedToGoogle(url: string): Promise<boolean> {
  try {
    const { status, body, url: answeredBy } = await guardedFetch(url, {
      userAgent: CRAWLER_USER_AGENT,
      timeoutMs: READ_TIMEOUT_MS,
      maxBytes: PAGE_MAX_BYTES,
    })
    return keepsGoogleOut({ status, noindex: parsePage(body, answeredBy, url).robotsNoindex })
  } catch (error) {
    console.warn(`[demande-indexation] ${url} non relue avant la demande : ${error instanceof Error ? error.message : String(error)}`)
    return false
  }
}
