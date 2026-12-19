// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the review of the companies without a site, at J+30 and J+60
// docs/cadrage-leads.md QUAL-5, R6 (P3c)
// ─────────────────────────────────────────────────────────────────────────────
//
// A company processed yesterday by INSEE almost never has a site yet (P3's
// recette: an address for 0.5 % of a day's companies). A month after its
// creation, then two, the ones still without one are looked at again, in the
// 11 h pass, right after the day's domains:
//   1. the domains their name suggests, checked again in the DNS: a name
//      registered since is kept, one without an address may have one now;
//   2. their domains that showed no site (none, parking, under construction)
//      go back to the night's reading, through the guard (R12);
//   3. the companies go back to qualification, which waits for those readings.
// Which companies are due, and when, is the SQL function's rule
// (`lead_reviews_due`, migration 036).
//
// Same switch as the collection (§ 4.6). Nothing here opens a connection to a
// site, nor sends anything; the outcome is figures (R14).

import { checkDomains } from '@/src/adapters/leads/dns'
import { parisDay } from '@/src/core/domain/leads/collection-days'
import type { DnsResult } from '@/src/core/domain/leads/domains'
import { prospectionSettings, type ProspectionSettings } from '@/lib/settings/values'
import { findCandidateDomains } from './collect-domains'
import { companiesDueForReview, markCompaniesReviewed } from './companies'
import { saveCandidateDomains, type CheckedDomain, type CompanyName } from './domains'

/** Companies reviewed per batch: under the 1,000 rows the API sends at once. */
export const REVIEW_BATCH = 500
/**
 * Per run: two days of creations (~1,150 each) reach J+30 and J+60 every day;
 * after a stop, the backlog clears over a few days.
 */
export const REVIEWS_PER_RUN = 5_000

export type ReviewOutcome =
  | { status: 'off'; reason: 'disabled' | 'no_key' }
  | {
      status: 'done'
      reviewed: number
      /** Candidate domains that exist, new or found again, and those with a web address. */
      found: number
      withSite: number
      unknown: number
      /** Domains given back to the night's reading. */
      reopened: number
    }
  | { status: 'failed'; reviewed: number; message: string }

export interface ReviewDeps {
  settings(): Promise<ProspectionSettings>
  companiesDueForReview(today: string, after: string | null, limit: number): Promise<CompanyName[]>
  checkDomains(domains: readonly string[]): Promise<Map<string, DnsResult>>
  saveCandidateDomains(domains: ReadonlyArray<CheckedDomain & { siren: string }>): Promise<void>
  markCompaniesReviewed(sirens: readonly string[], today: string): Promise<number>
  now(): Date
}

const defaultDeps: ReviewDeps = {
  settings: prospectionSettings,
  companiesDueForReview,
  checkDomains: (domains) => checkDomains(domains),
  saveCandidateDomains,
  markCompaniesReviewed,
  now: () => new Date(),
}

export async function reviewCompanies(deps: ReviewDeps = defaultDeps): Promise<ReviewOutcome> {
  const settings = await deps.settings()
  if (!settings.enabled) return { status: 'off', reason: 'disabled' }
  if (!settings.sireneKey) return { status: 'off', reason: 'no_key' }

  const today = parisDay(deps.now())
  const totals = { reviewed: 0, found: 0, withSite: 0, unknown: 0, reopened: 0 }
  try {
    let after: string | null = null
    for (let done = 0; done < REVIEWS_PER_RUN; done += REVIEW_BATCH) {
      const companies = await deps.companiesDueForReview(today, after, REVIEW_BATCH)
      if (companies.length === 0) break
      after = companies[companies.length - 1].siren

      const search = await findCandidateDomains(companies, deps.checkDomains)
      // The domains first: a batch whose domains are not saved is not marked, and comes back tomorrow.
      await deps.saveCandidateDomains(search.found)
      totals.reopened += await deps.markCompaniesReviewed(
        companies.map((company) => company.siren),
        today,
      )

      totals.reviewed += companies.length
      totals.found += search.found.length
      totals.withSite += search.found.filter((entry) => entry.dns === 'web').length
      totals.unknown += search.unknown
      if (companies.length < REVIEW_BATCH) break
    }
    return { status: 'done', ...totals }
  } catch (error) {
    return { status: 'failed', reviewed: totals.reviewed, message: error instanceof Error ? error.message : String(error) }
  }
}
