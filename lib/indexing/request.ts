// ─────────────────────────────────────────────────────────────────────────────
// « Demander l'indexation », three times a day
// SEO Engine - Ask Google to crawl the pages it has never seen (L10).
// ─────────────────────────────────────────────────────────────────────────────
//
// The nightly check (check.ts) finds the pages Google has never crawled and
// resends sitemaps and IndexNow. This job goes one step further: for those
// pages it clicks « Demander l'indexation » in Search Console, through the
// `indexer` container (requester.ts). The rules are in the domain
// (src/core/domain/indexing/request.ts): never-crawled pages only, 14 days
// between two requests of a page, 3 per site and per day. A page that keeps
// Google out by itself (page-door.ts) is set aside without asking.
//
// Three runs a day (lib/scheduler/cron.ts), ONE request per site and per run:
// the daily cap is spread over the day, as a person would. Between two
// requests, 20 to 45 seconds.
//
// Runs in this process only, like every job of lib/scheduler/cron.ts.

import { addDays } from '@/src/core/domain/indexing/status'
import {
  isPageOutcome,
  pageAfterRequest,
  quotaPausedUntil,
  requestsLeftToday,
  stopsAllRequests,
  type IndexRequestOutcome,
} from '@/src/core/domain/indexing/request'
import { isClosedToGoogle } from './page-door'
import { indexerFromEnv, type IndexRequester } from './requester'
import { supabaseIndexRequestStore, type IndexRequestStore } from './request-store'

/** Three runs a day × one = the daily cap of three, spread over the day. */
export const REQUESTS_PER_RUN = 1

/** Pages tried per site and per run when Google offers no request on the first ones. */
export const ATTEMPTS_PER_RUN = 3

/** Pages read per site and per run to find one worth asking for: a section deleted since the crawl must not take the day. */
export const CANDIDATES_PER_RUN = 30

const PAUSE_MIN_MS = 20_000
const PAUSE_SPREAD_MS = 25_000

export interface IndexRequestDeps {
  store: IndexRequestStore
  /** `null` when INDEXER_URL / INDEXER_TOKEN are not set: the feature is off. */
  requester: IndexRequester | null
  /** Does the live page keep Google out by itself: deleted, or noindex? */
  isClosed(url: string): Promise<boolean>
  now(): Date
  pause(ms: number): Promise<void>
  random(): number
}

export function defaultIndexRequestDeps(): IndexRequestDeps {
  return {
    store: supabaseIndexRequestStore,
    requester: indexerFromEnv(),
    isClosed: isClosedToGoogle,
    now: () => new Date(),
    pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    random: Math.random,
  }
}

export interface RequestAttempt {
  url: string
  outcome: IndexRequestOutcome
  detail: string | null
}

export interface SiteRequestReport {
  siteId: string
  property: string
  requested: string[]
  attempts: RequestAttempt[]
  /** Set aside without asking Google: deleted, or noindex. */
  closed: string[]
  skipped: 'paused' | 'daily_cap' | 'nothing_due' | null
  error: string | null
}

export interface IndexRequestReport {
  status: 'done' | 'skipped' | 'stopped' | 'failed'
  skipReason: 'not_configured' | 'session_blocked' | null
  /** The answer that stopped every request: session lost or challenge. */
  stoppedBy: RequestAttempt | null
  sites: SiteRequestReport[]
  error: string | null
}

export async function requestIndexingForAllSites(deps: IndexRequestDeps = defaultIndexRequestDeps()): Promise<IndexRequestReport> {
  const report: IndexRequestReport = { status: 'done', skipReason: null, stoppedBy: null, sites: [], error: null }
  const { requester } = deps

  if (!requester) {
    console.log('[demande-indexation] désactivée : INDEXER_URL et INDEXER_TOKEN absents')
    return { ...report, status: 'skipped', skipReason: 'not_configured' }
  }

  try {
    const session = await deps.store.session()
    if (session.status !== 'ok') {
      console.warn(`[demande-indexation] en pause depuis ${session.changed_at} : session Google ${session.status}, reconnexion attendue`)
      return { ...report, status: 'skipped', skipReason: 'session_blocked' }
    }

    let sent = 0
    for (const site of await deps.store.listSites()) {
      const siteReport: SiteRequestReport = {
        siteId: site.siteId, property: site.property, requested: [], attempts: [], closed: [], skipped: null, error: null,
      }
      report.sites.push(siteReport)

      try {
        const now = deps.now()
        if (site.pausedUntil && new Date(site.pausedUntil).getTime() > now.getTime()) {
          siteReport.skipped = 'paused'
          continue
        }
        const allowed = Math.min(REQUESTS_PER_RUN, requestsLeftToday(await deps.store.requestedSince(site.siteId, addDays(now, -2)), now))
        if (allowed === 0) {
          siteReport.skipped = 'daily_cap'
          continue
        }
        const pages = await deps.store.listCandidates(site.siteId, now, CANDIDATES_PER_RUN)
        if (pages.length === 0) {
          siteReport.skipped = 'nothing_due'
          continue
        }

        for (const page of pages) {
          if (siteReport.requested.length >= allowed || siteReport.attempts.length >= ATTEMPTS_PER_RUN) break
          if (await deps.isClosed(page.url)) {
            await deps.store.savePage(page.id, pageAfterRequest('not_offered', deps.now()))
            siteReport.closed.push(page.url)
            continue
          }
          if (sent > 0) await deps.pause(PAUSE_MIN_MS + deps.random() * PAUSE_SPREAD_MS)
          sent++

          const answer = await requester.request(page.inspection_link)
          const answeredAt = deps.now()
          const attempt: RequestAttempt = { url: page.url, ...answer }
          siteReport.attempts.push(attempt)

          if (stopsAllRequests(answer.outcome)) {
            await deps.store.blockSession(answer.outcome, answer.detail, answeredAt)
            console.error(`[demande-indexation] ARRÊT : ${answer.outcome} sur ${page.url}, plus aucune demande avant reconnexion`, answer.detail)
            return { ...report, status: 'stopped', stoppedBy: attempt }
          }
          if (answer.outcome === 'quota') {
            await deps.store.pauseSite(site.siteId, quotaPausedUntil(answeredAt))
            break
          }
          if (isPageOutcome(answer.outcome)) await deps.store.savePage(page.id, pageAfterRequest(answer.outcome, answeredAt))
          if (answer.outcome === 'requested') siteReport.requested.push(page.url)
        }
      } catch (error) {
        siteReport.error = error instanceof Error ? error.message : String(error)
      } finally {
        logSite(siteReport)
      }
    }
    return report
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('[demande-indexation] échec', message)
    return { ...report, status: 'failed', error: message }
  }
}

function logSite(site: SiteRequestReport): void {
  const outcomes = site.attempts.map((attempt) => attempt.outcome).join(',') || '-'
  const line = `[demande-indexation] site=${site.siteId} demandees=${site.requested.length} issues=${outcomes} ecartees=${site.closed.length} ignore=${site.skipped ?? '-'}`
  if (site.error) console.error(line, site.error)
  else console.log(line)
}
