// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the daily collection of domains
// docs/cadrage-leads.md SRC-4, SRC-5, § 4.6 (P2)
// ─────────────────────────────────────────────────────────────────────────────
//
// Run by the scheduler right after the collection of companies
// (lib/scheduler/cron.ts), in three steps that fail on their own:
//   1. AFNIC: each day of the past week not read yet — the .fr registered that
//      day, each checked in the DNS (SRC-4);
//   2. candidates: for each kept company not looked at yet, the domains its
//      name suggests, checked in the DNS; the ones that exist are kept (SRC-5);
//   3. purge: the AFNIC domains no company claimed within 60 days.
//
// Same switch as the companies (§ 4.6): off, or without a Sirene key, nothing
// runs. Nothing here opens a connection to a domain, nor sends anything.
//
// A candidate the DNS could not answer (`unknown`) is not kept, and its company
// counts as looked at: the review at J+30 (QUAL-5) will look again, rather than
// this task trying the same broken name server every day.

import { readRegisteredDomains, type DomainList } from '@/src/adapters/leads/afnic'
import { checkDomains } from '@/src/adapters/leads/dns'
import { CATCH_UP_DAYS, daysToCollect, parisDay, shiftDay } from '@/src/core/domain/leads/collection-days'
import { candidateDomains, DNS_RESULTS, isFound, LISTED_DOMAIN_RETENTION_DAYS, type DnsResult } from '@/src/core/domain/leads/domains'
import { prospectionSettings, type ProspectionSettings } from '@/lib/settings/values'
import { doneDaysSince, failCollection, finishCollection, startCollection, type CollectionSummary } from './collections'
import {
  markCompaniesChecked,
  purgeListedDomains,
  saveCandidateDomains,
  saveListedDomains,
  uncheckedCompanies,
  type CheckedDomain,
  type CompanyName,
  type UncheckedCompany,
} from './domains'

/**
 * Companies looked at per run. A day is ~1,150; the first run after the switch
 * is turned on catches up a week (~8,000) over two days rather than holding the
 * scheduler for a quarter of an hour.
 */
export const COMPANIES_PER_RUN = 5_000

export type DnsCounts = Record<DnsResult, number>

export type ListDayOutcome =
  | { day: string; status: 'done'; summary: CollectionSummary; dns: DnsCounts }
  | { day: string; status: 'failed'; message: string }

export type CandidatesOutcome =
  | { status: 'done'; companies: number; tried: number; found: number; withSite: number; unknown: number }
  | { status: 'failed'; message: string }

export type DomainsOutcome =
  | { status: 'off'; reason: 'disabled' | 'no_key' }
  | {
      status: 'ran'
      days: ListDayOutcome[]
      candidates: CandidatesOutcome
      purge: { status: 'done'; deleted: number } | { status: 'failed'; message: string }
    }

export interface CollectDomainsDeps {
  settings(): Promise<ProspectionSettings>
  readRegisteredDomains(day: string): Promise<DomainList>
  checkDomains(domains: readonly string[]): Promise<Map<string, DnsResult>>
  saveListedDomains(day: string, domains: readonly CheckedDomain[]): Promise<void>
  uncheckedCompanies(limit: number): Promise<UncheckedCompany[]>
  saveCandidateDomains(domains: ReadonlyArray<CheckedDomain & { siren: string }>): Promise<void>
  markCompaniesChecked(sirens: readonly string[]): Promise<void>
  purgeListedDomains(before: string): Promise<number>
  doneDaysSince(since: string): Promise<Set<string>>
  startCollection(day: string): Promise<void>
  finishCollection(day: string, summary: CollectionSummary): Promise<void>
  failCollection(day: string, message: string): Promise<void>
  now(): Date
}

const defaultDeps: CollectDomainsDeps = {
  settings: prospectionSettings,
  readRegisteredDomains: (day) => readRegisteredDomains(day),
  checkDomains: (domains) => checkDomains(domains),
  saveListedDomains,
  uncheckedCompanies,
  saveCandidateDomains,
  markCompaniesChecked,
  purgeListedDomains,
  doneDaysSince: (since) => doneDaysSince('afnic', since),
  startCollection: (day) => startCollection('afnic', day),
  finishCollection: (day, summary) => finishCollection('afnic', day, summary),
  failCollection: (day, message) => failCollection('afnic', day, message),
  now: () => new Date(),
}

export async function collectDomains(deps: CollectDomainsDeps = defaultDeps): Promise<DomainsOutcome> {
  const settings = await deps.settings()
  if (!settings.enabled) return { status: 'off', reason: 'disabled' }
  if (!settings.sireneKey) return { status: 'off', reason: 'no_key' }

  const today = parisDay(deps.now())
  const days: ListDayOutcome[] = []
  // AFNIC keeps a day's list 7 days: the catch-up window of the companies fits.
  for (const day of daysToCollect(today, await deps.doneDaysSince(shiftDay(today, -CATCH_UP_DAYS)))) {
    days.push(await collectListDay(day, deps))
  }

  const candidates = await collectCandidates(deps)

  let purge: Extract<DomainsOutcome, { status: 'ran' }>['purge']
  try {
    purge = { status: 'done', deleted: await deps.purgeListedDomains(shiftDay(today, -LISTED_DOMAIN_RETENTION_DAYS)) }
  } catch (error) {
    purge = { status: 'failed', message: messageOf(error) }
  }

  return { status: 'ran', days, candidates, purge }
}

async function collectListDay(day: string, deps: CollectDomainsDeps): Promise<ListDayOutcome> {
  await deps.startCollection(day)
  try {
    const list = await deps.readRegisteredDomains(day)
    const answers = await deps.checkDomains(list.domains)
    const checked = list.domains.map((domain) => ({ domain, dns: answers.get(domain) ?? 'unknown' }))
    await deps.saveListedDomains(day, checked)

    const summary: CollectionSummary = {
      read: list.domains.length + list.unreadable,
      kept: list.domains.length,
      excluded: list.unreadable > 0 ? { nom_illisible: list.unreadable } : {},
    }
    await deps.finishCollection(day, summary)
    return { day, status: 'done', summary, dns: countAnswers(checked.map((entry) => entry.dns)) }
  } catch (error) {
    const message = messageOf(error)
    // If even this write fails, its error goes up to the scheduler's journal;
    // the day stays `running`, and the next run reopens it.
    await deps.failCollection(day, message)
    return { day, status: 'failed', message }
  }
}

async function collectCandidates(deps: CollectDomainsDeps): Promise<CandidatesOutcome> {
  try {
    const companies = await deps.uncheckedCompanies(COMPANIES_PER_RUN)
    const search = await findCandidateDomains(companies, deps.checkDomains)
    await deps.saveCandidateDomains(search.found)
    await deps.markCompaniesChecked(companies.map((company) => company.siren))
    return {
      status: 'done',
      companies: companies.length,
      tried: search.tried,
      found: search.found.length,
      withSite: search.found.filter((entry) => entry.dns === 'web').length,
      unknown: search.unknown,
    }
  } catch (error) {
    return { status: 'failed', message: messageOf(error) }
  }
}

export interface CandidateSearch {
  /** The candidates that exist, each with the first company whose name gave it. */
  found: Array<CheckedDomain & { siren: string }>
  /** Distinct domains asked to the DNS. */
  tried: number
  /** Candidates the DNS could not answer: not kept. */
  unknown: number
}

/**
 * The domains the companies' names suggest (SRC-5), checked in the DNS. Used
 * by the day's companies and by their reviews at J+30 and J+60 (QUAL-5).
 */
export async function findCandidateDomains(
  companies: readonly CompanyName[],
  check: (domains: readonly string[]) => Promise<Map<string, DnsResult>>,
): Promise<CandidateSearch> {
  const tried = companies.map((company) => ({ siren: company.siren, domains: candidateDomains(company.name, company.city) }))
  const answers = await check([...new Set(tried.flatMap((company) => company.domains))])

  // One row per domain: two companies whose names give the same domain — the
  // first one read keeps it, and P3 settles whose it is.
  const found = new Map<string, CheckedDomain & { siren: string }>()
  let unknown = 0
  for (const company of tried) {
    for (const domain of company.domains) {
      const dns = answers.get(domain) ?? 'unknown'
      if (dns === 'unknown') unknown += 1
      if (isFound(dns) && !found.has(domain)) found.set(domain, { domain, siren: company.siren, dns })
    }
  }
  return { found: [...found.values()], tried: answers.size, unknown }
}

function countAnswers(results: readonly DnsResult[]): DnsCounts {
  const counts = Object.fromEntries(DNS_RESULTS.map((result) => [result, 0])) as DnsCounts
  for (const result of results) counts[result] += 1
  return counts
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
