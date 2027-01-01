// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the nightly mini-audits
// docs/cadrage-leads.md AUD-1, R12, § 4.5, § 4.6 (P4)
// ─────────────────────────────────────────────────────────────────────────────
//
// Run right after the qualification (lib/scheduler/cron.ts, 1 h 30): every
// prospect we can write to — an address published on its site, a contact
// window not yet past — and without an audit of its current site gets one, or
// with an audit built on the rules before P8 (`lead_audits_due`, migration 045).
// Its home and sitemap are read once, through the network guard (R12), by the
// same robot as the qualification (CNXBot, robots.txt respected); the report
// is frozen in lead_audits with two tokens, the page's and the unsubscribe's.
//
// Since P9b, the report also carries the prospect's place on Google Maps when it
// was read (lib/leads/standings.ts), its first competitor's site counted the same
// way, and Google's test of both on a phone. A place read after the audit has it
// built again the next night (`lead_audits_due`, migration 052). Since P9d, how
// often the search is made too, under the same rule (migration 054).
//
// An online shop is set beside the first specialised shop of Google's first page
// instead (P9f, lib/leads/shops.ts): what each has on its shelves is read with its
// site, and a search made after the audit has it built again (migration 057).
//
// A site being prepared has its audit too, with nothing marked down (P10). One
// that cannot be audited tonight (closed, down, a page nobody wrote) gets none,
// and comes back tomorrow while its window lasts. Same switch as the collection
// (§ 4.6); nothing here sends anything, and the outcome is figures (R14).

import { testOnPhone, type PhoneTestResult } from '@/src/adapters/leads/pagespeed'
import { auditShop, auditSite } from '@/src/adapters/leads/site-reader'
import { buildReport, pagesOf, type AuditFindings, type AuditReport, type ReadPlace, type ReadShop, type SiteObservation } from '@/src/core/domain/leads/audit'
import { parisDay } from '@/src/core/domain/leads/collection-days'
import type { Demand } from '@/src/core/domain/leads/demand'
import { reasonsToWrite } from '@/src/core/domain/leads/reasons'
import type { Shelf } from '@/src/core/domain/leads/shelf'
import { createServiceClient } from '@/lib/supabase'
import { pageSpeedKey, prospectionSettings, type ProspectionSettings } from '@/lib/settings/values'
import { newLeadToken } from './links'
import { inPool } from './pool'
import { standingsOf, type LeadStanding, type ShopPage } from './standing-store'
import { demandOf } from './volumes'

/** Audits per night: a day brings a few dozen prospects with an address; a first night after a stop, more. */
export const AUDITS_PER_RUN = 500
/** Sites read at once. */
export const AUDIT_CONCURRENCY = 8
/** Audits saved per write. */
export const AUDIT_SAVE_BATCH = 100

export interface LeadToAudit {
  leadId: string
  domain: string
  siteUrl: string
  /** Declared (NAF): what a site being prepared is offered (P10). */
  activity: string | null
}

export interface NewAudit {
  leadId: string
  domain: string
  token: string
  unsubscribeToken: string
  report: AuditReport
}

export type AuditOutcome =
  | { status: 'off'; reason: 'disabled' | 'no_key' }
  /** `tested`: audits with Google's test; `testProblem`: why the first one without it has none. */
  | { status: 'done'; audited: number; unreadable: number; tested: number; testProblem: string | null }
  | { status: 'failed'; audited: number; message: string }

export interface AuditDeps {
  settings(): Promise<ProspectionSettings>
  leadsToAudit(today: string, limit: number): Promise<LeadToAudit[]>
  standingsOf(leads: readonly LeadToAudit[]): Promise<Map<string, LeadStanding>>
  /** How often these searches are made, by their key. */
  demandOf(searchKeys: readonly string[]): Promise<Map<string, Demand>>
  /** Null: no key, no test. */
  pageSpeedKey(): Promise<string | null>
  testOnPhone(siteUrl: string, apiKey: string): Promise<PhoneTestResult>
  auditSite(siteUrl: string): Promise<SiteObservation | null>
  /** The same for a shop, with what it has on its shelves for a product (P9f). */
  auditShop(siteUrl: string, product: string): Promise<{ site: SiteObservation; shelf: Shelf } | null>
  saveAudits(audits: readonly NewAudit[]): Promise<void>
  newToken(): string
  now(): Date
}

// ─── Storage ─────────────────────────────────────────────────────────────────

interface DueRow {
  lead_id: string
  domain: string
  site_url: string
  activity: string | null
}

/** The prospects to audit today, best score first (`lead_audits_due`, migration 037). */
export async function leadsToAudit(today: string, limit: number): Promise<LeadToAudit[]> {
  const { data, error } = await createServiceClient().rpc('lead_audits_due', { p_today: today, p_limit: limit })
  if (error) throw new Error(`prospects à auditer illisibles : ${error.message}`)
  return ((data ?? []) as DueRow[]).map((row) => ({
    leadId: row.lead_id,
    domain: row.domain,
    siteUrl: row.site_url,
    activity: row.activity,
  }))
}

/**
 * One write per batch; an audit made again keeps its tokens (`lead_save_audits`).
 * Each goes with the number of gaps an e-mail may name: without one, the night
 * prepares no e-mail (A5, migration 053).
 */
export async function saveAudits(audits: readonly NewAudit[]): Promise<void> {
  if (audits.length === 0) return
  const { error } = await createServiceClient().rpc('lead_save_audits', {
    p_audits: audits.map((audit) => ({
      lead_id: audit.leadId,
      domain: audit.domain,
      token: audit.token,
      unsubscribe_token: audit.unsubscribeToken,
      report: audit.report,
      gaps: reasonsToWrite(audit.report),
    })),
  })
  if (error) throw new Error(`audits non enregistrés : ${error.message}`)
}

// ─── The night's run ─────────────────────────────────────────────────────────

const defaultDeps: AuditDeps = {
  settings: prospectionSettings,
  leadsToAudit,
  standingsOf,
  demandOf,
  pageSpeedKey,
  testOnPhone: (siteUrl, apiKey) => testOnPhone(siteUrl, apiKey),
  auditSite: (siteUrl) => auditSite(siteUrl),
  auditShop: (siteUrl, product) => auditShop(siteUrl, product),
  saveAudits,
  newToken: newLeadToken,
  now: () => new Date(),
}

export async function buildAudits(deps: AuditDeps = defaultDeps): Promise<AuditOutcome> {
  const settings = await deps.settings()
  if (!settings.enabled) return { status: 'off', reason: 'disabled' }
  if (!settings.sireneKey) return { status: 'off', reason: 'no_key' }

  const today = parisDay(deps.now())
  let audited = 0
  let unreadable = 0
  let tested = 0
  let testProblem: string | null = null
  try {
    const apiKey = await deps.pageSpeedKey()
    const leads = await deps.leadsToAudit(today, AUDITS_PER_RUN)
    for (let start = 0; start < leads.length; start += AUDIT_SAVE_BATCH) {
      const chunk = leads.slice(start, start + AUDIT_SAVE_BATCH)
      const standings = await deps.standingsOf(chunk)
      const demands = await deps.demandOf([...standings.values()].flatMap(({ searchKey }) => searchKey ?? []))
      const built = await inPool(chunk, AUDIT_CONCURRENCY, (lead) => {
        const standing = standings.get(lead.leadId) ?? null
        return reportOn(lead, { standing, demand: demands.get(standing?.searchKey ?? '') ?? null }, apiKey, today, deps)
      })
      const audits: NewAudit[] = []
      chunk.forEach((lead, index) => {
        const done = built[index]
        if (!done) {
          unreadable += 1
          return
        }
        if (done.report.test) tested += 1
        else testProblem ??= done.testProblem
        audits.push({
          leadId: lead.leadId,
          domain: lead.domain,
          token: deps.newToken(),
          unsubscribeToken: deps.newToken(),
          report: done.report,
        })
      })
      await deps.saveAudits(audits)
      audited += audits.length
    }
    return { status: 'done', audited, unreadable, tested, testProblem }
  } catch (error) {
    return { status: 'failed', audited, message: error instanceof Error ? error.message : String(error) }
  }
}

interface Built {
  report: AuditReport
  testProblem: string | null
}

/** One prospect's report, or null when its site cannot be audited tonight. */
async function reportOn(
  lead: LeadToAudit,
  { standing, demand }: { standing: LeadStanding | null; demand: Demand | null },
  apiKey: string | null,
  today: string,
  deps: AuditDeps,
): Promise<Built | null> {
  // auditSite and auditShop answer null for what they cannot read; a throw is a bug, kept to its site.
  const orNull = <T>(reading: Promise<T | null>): Promise<T | null> => reading.catch(() => null)
  const searched = searchedShop(standing)
  const shop = searched && (await orNull(deps.auditShop(lead.siteUrl, searched.query)))
  const site = searched ? shop?.site ?? null : await orNull(deps.auditSite(lead.siteUrl))
  if (!site) return null

  const place = placeOf(standing)
  const rivalShop = searched?.google.rival ?? null
  const rivalUrl = rivalShop ? `${new URL(rivalShop.url).origin}/` : place?.competitor ? bareUrl(place.competitor.website) : null
  const readRival = async (siteUrl: string): Promise<{ site: SiteObservation; products: number | null } | null> => {
    const other = searched ? await deps.auditShop(siteUrl, searched.query) : null
    const otherSite = searched ? other?.site ?? null : await deps.auditSite(siteUrl)
    return otherSite && { site: otherSite, products: other?.shelf.products ?? null }
  }
  const test = async (siteUrl: string): Promise<PhoneTestResult | null> => (apiKey ? deps.testOnPhone(siteUrl, apiKey) : null)
  // A waiting page has no speed worth a test, nor anything to set beside the first one's.
  const open = site.state === 'open'
  const [own, rivalRead, rivalTest] = await Promise.all([open ? test(site.siteUrl) : null, rivalUrl ? orNull(readRival(rivalUrl)) : null, open && rivalUrl ? test(rivalUrl) : null])
  const rival = rivalRead?.site.state === 'open' ? rivalRead : null
  const findings: AuditFindings = {
    place,
    shop: searched && shop && {
      query: searched.query,
      rank: searched.rank,
      readOn: searched.readOn,
      known: searched.google.known,
      ai: searched.google.ai,
      holders: searched.google.holders,
      shelf: shop.shelf,
      rival: rivalShop && { rank: rivalShop.rank, host: rivalShop.host, url: rivalShop.url, title: rival?.site.title ?? '', products: rival?.products ?? null },
    } satisfies ReadShop,
    demand,
    rivalPages: rival && pagesOf(rival.site),
    rivalTest: rivalTest?.ok ? rivalTest.test : null,
    test: own?.ok ? own.test : null,
  }
  return {
    report: buildReport(site, today, findings, lead.activity),
    testProblem: own && !own.ok ? own.reason : null,
  }
}

/** A shop that was looked for on Google, whether it is on the first page or not. */
function searchedShop(standing: LeadStanding | null): (LeadStanding & { query: string; google: ShopPage }) | null {
  if (!standing || (standing.outcome !== 'listed' && standing.outcome !== 'unlisted')) return null
  const { query, google } = standing
  return query !== null && google !== null ? { ...standing, query, google } : null
}

/** Only a search that was made says something of a place. */
function placeOf(standing: LeadStanding | null): ReadPlace | null {
  if (!standing || standing.query === null) return null
  const { outcome, query, rank, resultsRead, readOn, own, leaders, competitor } = standing
  if (outcome !== 'ranked' && outcome !== 'unranked' && outcome !== 'absent' && outcome !== 'unsure') return null
  return { outcome, query, rank, resultsRead, readOn, own, leaders, competitor }
}

const CAMPAIGN_TAG = /^(?:utm_|gclid$|fbclid$)/

/** A profile links to its site with the tags of a campaign: the page is the same without them. */
function bareUrl(website: string): string {
  const url = new URL(website)
  for (const tag of [...url.searchParams.keys()].filter((key) => CAMPAIGN_TAG.test(key))) url.searchParams.delete(tag)
  url.hash = ''
  return url.toString()
}
