// ─────────────────────────────────────────────────────────────────────────────
// « Demander l'indexation » — which page, how often, and what an answer means
// SEO Engine - Pure rules of the automatic indexing request (L10, decisions 28 to 32).
// ─────────────────────────────────────────────────────────────────────────────
//
// Google has no API for the « Demander l'indexation » button of the URL
// Inspection screen. The engine clicks it itself, in a Chrome signed in to the
// owner's main Google account (lib/indexing/request.ts, container `indexer`).
// That account holds every Search Console property: the rules below keep the
// volume small and stop at the first sign that Google is suspicious.
//
//   - Only pages Google has NEVER CRAWLED. A page crawled and left out was
//     judged on its content: asking again changes nothing (decision 29).
//   - Never a page that keeps Google out by itself (deleted, noindex): Google
//     rejects the request, and it cost the place of a page that needed one.
//   - At most once every 14 days per page, and 3 requests per site and per
//     Paris day (decision 30), spread over the day (decision 31).
//   - Quota spent on a property: that site waits 24 hours.
//   - Session lost, captcha or identity check: EVERYTHING stops until someone
//     signs in again and resumes from the tool. Never an automatic retry.

import { addDays } from './status'
import { parisDay } from '../client-space/overview'

/** What the indexer answered for one page — the contract with the `indexer` container. */
export type IndexRequestOutcome =
  /** Google: « Indexing requested », the URL joined the priority crawl queue. */
  | 'requested'
  /** The page is not eligible: no request offered, a stale link, or a request Google rejected after testing the live page. */
  | 'not_offered'
  /** Google's daily quota of requests for this property is spent. */
  | 'quota'
  /** The Google session is gone: someone must sign in again. */
  | 'login_required'
  /** Captcha, « unusual activity » or identity check: a human looks before anything else. */
  | 'challenge'
  /** Timeout, network, an unexpected screen: the page is tried again another day. */
  | 'failed'

export const INDEX_REQUEST_OUTCOMES: readonly IndexRequestOutcome[] = [
  'requested', 'not_offered', 'quota', 'login_required', 'challenge', 'failed',
]

/** The outcomes written on the page itself; the others are about the site or the session. */
export type PageRequestOutcome = Extract<IndexRequestOutcome, 'requested' | 'not_offered' | 'failed'>

/** The session states of `index_request_session`. */
export type IndexRequestSessionStatus = 'ok' | 'login_required' | 'challenge'

/** Decision 30. */
export const INDEX_REQUESTS_PER_SITE_PER_DAY = 3

/** Google keeps a requested URL in its priority queue: asking again sooner changes nothing. */
export const INDEX_REQUEST_COOLDOWN_DAYS = 14

/** The page was not eligible: it is looked at again after the same delay. */
export const NOT_OFFERED_RETRY_DAYS = 14

/** A technical failure says nothing about the page: tomorrow. */
export const FAILED_REQUEST_RETRY_DAYS = 1

export const QUOTA_PAUSE_HOURS = 24

const HOUR_MS = 3_600_000

/** The page fields the choice reads. */
export interface RequestCandidate {
  state: string
  inspection_link: string | null
  next_index_request_at: string | null
}

/**
 * Can this page be requested now? Never crawled, inspected (the request opens
 * Google's own inspection link: a URL in its place is a 404), and out of its
 * cooldown.
 */
export function isRequestable(page: RequestCandidate, now: Date): boolean {
  if (page.state !== 'not_discovered') return false
  if (!page.inspection_link) return false
  return page.next_index_request_at === null || new Date(page.next_index_request_at).getTime() <= now.getTime()
}

/** What the live page answered. */
export interface LivePage {
  status: number
  noindex: boolean
}

const GONE: ReadonlySet<number> = new Set([404, 410])

/**
 * Does the page keep Google out by itself? Only what it says plainly counts: a
 * 403 or a 503 may be meant for us alone, and the page of a firewall says noindex.
 */
export function keepsGoogleOut({ status, noindex }: LivePage): boolean {
  return GONE.has(status) || (noindex && status >= 200 && status < 300)
}

/** Requests still allowed today for a site, from the dates of its recent successful requests. */
export function requestsLeftToday(requestedAts: readonly string[], now: Date): number {
  const today = parisDay(now)
  const madeToday = requestedAts.filter((requestedAt) => parisDay(requestedAt) === today).length
  return Math.max(0, INDEX_REQUESTS_PER_SITE_PER_DAY - madeToday)
}

/** Login lost or challenge: no other request is sent, on any site, until a human resumes. */
export function stopsAllRequests(outcome: IndexRequestOutcome): outcome is 'login_required' | 'challenge' {
  return outcome === 'login_required' || outcome === 'challenge'
}

export function quotaPausedUntil(now: Date): Date {
  return new Date(now.getTime() + QUOTA_PAUSE_HOURS * HOUR_MS)
}

export function isPageOutcome(outcome: IndexRequestOutcome): outcome is PageRequestOutcome {
  return outcome === 'requested' || outcome === 'not_offered' || outcome === 'failed'
}

/** What an answer writes on the page. `index_requested_at` only moves on success. */
export interface PageRequestUpdate {
  index_request_outcome: PageRequestOutcome
  index_requested_at?: string
  next_index_request_at: string
}

export function pageAfterRequest(outcome: PageRequestOutcome, now: Date): PageRequestUpdate {
  switch (outcome) {
    case 'requested':
      return {
        index_request_outcome: outcome,
        index_requested_at: now.toISOString(),
        next_index_request_at: addDays(now, INDEX_REQUEST_COOLDOWN_DAYS).toISOString(),
      }
    case 'not_offered':
      return { index_request_outcome: outcome, next_index_request_at: addDays(now, NOT_OFFERED_RETRY_DAYS).toISOString() }
    case 'failed':
      return { index_request_outcome: outcome, next_index_request_at: addDays(now, FAILED_REQUEST_RETRY_DAYS).toISOString() }
  }
}
