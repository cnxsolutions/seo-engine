// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the nightly qualification
// docs/cadrage-leads.md QUAL-1 to QUAL-4, R1, R4, R5, R12, § 4.6 (P3)
// ─────────────────────────────────────────────────────────────────────────────
//
// Run by the scheduler at night (lib/scheduler/cron.ts), in two steps that
// fail on their own:
//   1. read the sites not read yet — the companies' candidates first, then
//      AFNIC's new .fr — through the network guard (R12), a few at a time,
//      saved every few hundred so that a stop loses little;
//   2. compute one prospect per company whose domains are all read: whose
//      domain it is (R5), the class of its site, its address (R4), its score,
//      its contact window (R6). A client (R1) or a company opposed since it
//      came in gets none.
//
// Same switch as the collection (§ 4.6). Nothing here sends anything, and no
// address reaches a log (R14): the outcome is figures.
//
// Collecte minimale: an address read on an AFNIC domain that declares no SIREN
// can belong to no company we know, now or later. It is not kept.

import { readSite, type SiteReading } from '@/src/adapters/leads/site-reader'
import { qualify, type CompanyToQualify, type Prospect } from '@/src/core/domain/leads/qualification'
import type { SiteClass } from '@/src/core/domain/leads/site'
import { priorityActivities, prospectionSettings, type ProspectionSettings } from '@/lib/settings/values'
import { clientHosts, companiesToQualify, saveProspects } from './prospects'
import { readingsFor, saveReadings, unreadDomains, type OwnedReading, type StoredSiteReading, type UnreadDomain } from './sites'
import { opposedEmails, opposedSirens } from './suppressions'

/**
 * Sites read per night. A day brings ~1,000 candidates with an address and
 * ~4,000 new .fr; the first night after the switch is turned on has a week to
 * catch up, which takes a few nights.
 */
export const SITES_PER_RUN = 10_000
/** Sites read at once: each is a few requests in a row, so this many hosts at a time. */
export const READ_CONCURRENCY = 16
/** Readings saved every this many sites. */
export const READ_CHUNK = 500
/** Companies qualified per batch, and per night at most. */
export const QUALIFY_BATCH = 500
export const COMPANIES_PER_RUN = 20_000

export type ClassCounts = Record<SiteClass | 'inconnu', number>

export type ReadOutcome =
  | { status: 'done'; read: number; classes: ClassCounts; withSiren: number; withEmail: number }
  | { status: 'failed'; read: number; message: string }

export type QualifyingOutcome =
  | {
      status: 'done'
      prospects: number
      proven: number
      hinted: number
      withEmail: number
      clients: number
      opposed: number
      /** Companies left for a later night: one of their sites is not read yet. */
      waiting: number
    }
  | { status: 'failed'; message: string }

export type QualificationOutcome =
  | { status: 'off'; reason: 'disabled' | 'no_key' }
  | { status: 'ran'; reading: ReadOutcome; qualifying: QualifyingOutcome }

export interface QualifyDeps {
  settings(): Promise<ProspectionSettings>
  priorityActivities(): Promise<readonly string[]>
  unreadDomains(limit: number): Promise<UnreadDomain[]>
  readSite(domain: string, company: UnreadDomain['company']): Promise<SiteReading>
  saveReadings(readings: readonly StoredSiteReading[]): Promise<void>
  companiesToQualify(after: string | null, limit: number): Promise<CompanyToQualify[]>
  readingsFor(sirens: readonly string[]): Promise<OwnedReading[]>
  clientHosts(): Promise<Set<string>>
  opposedSirens(sirens: readonly string[]): Promise<Set<string>>
  opposedEmails(emails: readonly string[]): Promise<Set<string>>
  saveProspects(prospects: readonly Prospect[], settled: readonly string[]): Promise<void>
}

const defaultDeps: QualifyDeps = {
  settings: prospectionSettings,
  priorityActivities,
  unreadDomains,
  readSite: (domain, company) => readSite(domain, company),
  saveReadings,
  companiesToQualify,
  readingsFor,
  clientHosts,
  opposedSirens,
  opposedEmails,
  saveProspects,
}

export async function qualifyProspects(deps: QualifyDeps = defaultDeps): Promise<QualificationOutcome> {
  const settings = await deps.settings()
  if (!settings.enabled) return { status: 'off', reason: 'disabled' }
  if (!settings.sireneKey) return { status: 'off', reason: 'no_key' }

  const reading = await readSites(deps)
  const qualifying = await qualifyCompanies(deps)
  return { status: 'ran', reading, qualifying }
}

// ─── 1. Reading ──────────────────────────────────────────────────────────────

const UNREADABLE: SiteReading = { siteClass: 'aucun', siteUrl: null, sirensFound: [], email: null, nameSeen: null }

async function readSites(deps: QualifyDeps): Promise<ReadOutcome> {
  const classes: ClassCounts = { aucun: 0, parking: 0, construction: 0, faible: 0, correct: 0, inconnu: 0 }
  let read = 0
  let withSiren = 0
  let withEmail = 0
  try {
    const domains = await deps.unreadDomains(SITES_PER_RUN)
    for (let start = 0; start < domains.length; start += READ_CHUNK) {
      const chunk = domains.slice(start, start + READ_CHUNK)
      // readSite answers « aucun » for what it cannot reach; a throw here is a bug, kept to its domain.
      const readings = await inPool(chunk, READ_CONCURRENCY, (entry) => deps.readSite(entry.domain, entry.company).catch(() => UNREADABLE))
      const stored = chunk.map((entry, index) => toStored(entry, readings[index]))
      await deps.saveReadings(stored)
      read += stored.length
      for (const entry of stored) {
        classes[entry.siteClass ?? 'inconnu'] += 1
        if (entry.sirensFound.length > 0) withSiren += 1
        if (entry.email) withEmail += 1
      }
    }
    return { status: 'done', read, classes, withSiren, withEmail }
  } catch (error) {
    return { status: 'failed', read, message: messageOf(error) }
  }
}

function toStored(entry: UnreadDomain, reading: SiteReading): StoredSiteReading {
  const linkable = entry.company !== null || reading.sirensFound.length > 0
  const email = linkable ? reading.email : null
  return {
    domain: entry.domain,
    siteClass: reading.siteClass,
    siteUrl: reading.siteUrl,
    sirensFound: reading.sirensFound,
    email: email?.email ?? null,
    emailPage: email?.page ?? null,
    nameSeen: reading.nameSeen,
  }
}

// ─── 2. Qualifying ───────────────────────────────────────────────────────────

async function qualifyCompanies(deps: QualifyDeps): Promise<QualifyingOutcome> {
  const totals = { prospects: 0, proven: 0, hinted: 0, withEmail: 0, clients: 0, opposed: 0, waiting: 0 }
  try {
    const [hosts, priorities] = await Promise.all([deps.clientHosts(), deps.priorityActivities()])
    let after: string | null = null
    for (let done = 0; done < COMPANIES_PER_RUN; done += QUALIFY_BATCH) {
      const companies = await deps.companiesToQualify(after, QUALIFY_BATCH)
      if (companies.length === 0) break
      after = companies[companies.length - 1].siren

      const sirens = companies.map((company) => company.siren)
      const [readings, opposed] = await Promise.all([deps.readingsFor(sirens), deps.opposedSirens(sirens)])

      const prospects: Prospect[] = []
      const settled: string[] = []
      for (const company of companies) {
        const theirs = readings.filter((entry) => entry.siren === company.siren || entry.sirensFound.includes(company.siren))
        // A site of theirs not read yet: the next night decides, with it.
        if (theirs.some((entry) => entry.siren === company.siren && entry.dns === 'web' && entry.readAt === null)) {
          totals.waiting += 1
          continue
        }
        if (opposed.has(company.siren)) {
          totals.opposed += 1
          settled.push(company.siren)
          continue
        }
        const verdict = qualify(company, theirs, { priorityActivities: priorities, clientHosts: hosts })
        if (verdict.status === 'client') {
          totals.clients += 1
          settled.push(company.siren)
          continue
        }
        prospects.push(verdict.prospect)
      }

      // R1 again, for the addresses: one on the list is dropped, the prospect stays.
      const silenced = await deps.opposedEmails(prospects.flatMap((prospect) => (prospect.email ? [prospect.email] : [])))
      const kept = prospects.map((prospect) =>
        prospect.email && silenced.has(prospect.email) ? { ...prospect, email: null, emailPage: null } : prospect,
      )

      await deps.saveProspects(kept, settled)
      totals.prospects += kept.length
      totals.proven += kept.filter((prospect) => prospect.match === 'siren').length
      totals.hinted += kept.filter((prospect) => prospect.match === 'indice').length
      totals.withEmail += kept.filter((prospect) => prospect.email !== null).length
      if (companies.length < QUALIFY_BATCH) break
    }
    return { status: 'done', ...totals }
  } catch (error) {
    return { status: 'failed', message: messageOf(error) }
  }
}

async function inPool<T, R>(items: readonly T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++
      results[index] = await work(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker))
  return results
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
