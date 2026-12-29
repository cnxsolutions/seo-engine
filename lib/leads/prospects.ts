// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — one prospect per company (migration 035)
// docs/cadrage-leads.md QUAL-1, QUAL-4, R1, R6 (P3)
// ─────────────────────────────────────────────────────────────────────────────
//
// The companies to qualify are read by SIREN, page by page; their prospects are
// written by batches through `lead_save_prospects`, which also attaches to a
// company the domain its SIREN proved, in the same transaction.
//
// R14: an error carries the database's message, never an address.

import { createServiceClient } from '@/lib/supabase'
import { parisDay } from '@/src/core/domain/leads/collection-days'
import type { CompanyToQualify, Prospect } from '@/src/core/domain/leads/qualification'
import { siteHost } from '@/src/core/domain/leads/site'
import type { CompanySource } from './companies'
import { readPaged } from './paged'

interface CompanyRow {
  siren: string
  activity: string | null
  created_on: string
  reviewed_on: string | null
  source: CompanySource
  created_at: string
}

/** The companies whose domains were looked for and whose prospect is not computed yet, by SIREN after `after`. */
export async function companiesToQualify(after: string | null, limit: number): Promise<CompanyToQualify[]> {
  const supabase = createServiceClient()
  const rows = await readPaged<CompanyRow>(limit, 'entreprises', (from, to) => {
    let query = supabase
      .from('lead_companies')
      .select('siren,activity,created_on,reviewed_on,source,created_at')
      .is('qualified_at', null)
      .not('domains_checked_at', 'is', null)
    if (after) query = query.gt('siren', after)
    return query.order('siren', { ascending: true }).range(from, to)
  })
  return rows.map((row) => ({
    siren: row.siren,
    activity: row.activity,
    createdOn: row.created_on,
    reviewedOn: row.reviewed_on,
    establishedOn: row.source === 'sirene_stock' ? parisDay(new Date(row.created_at)) : null,
  }))
}

/**
 * Writes the prospects of a batch, and marks `settled` — companies of the batch
 * that get no prospect (already clients, or opposed since they came in) — as
 * qualified, their former prospect removed.
 */
export async function saveProspects(prospects: readonly Prospect[], settled: readonly string[]): Promise<void> {
  const { error } = await createServiceClient().rpc('lead_save_prospects', {
    p_prospects: prospects.map((prospect) => ({
      siren: prospect.siren,
      domain: prospect.domain,
      match: prospect.match,
      site_class: prospect.siteClass,
      email: prospect.email,
      email_page: prospect.emailPage,
      score: prospect.score,
      contact_from: prospect.contactFrom,
      contact_until: prospect.contactUntil,
    })),
    p_settled: settled,
  })
  if (error) throw new Error(`prospects non enregistrés : ${error.message}`)
}

/** The hosts of the sites the engine works for (R1): a company on one of them is a client. */
export async function clientHosts(): Promise<Set<string>> {
  const supabase = createServiceClient()
  const rows = await readPaged<{ url: string }>(100_000, 'sites', (from, to) =>
    supabase.from('sites').select('url').order('id', { ascending: true }).range(from, to),
  )
  const hosts = new Set<string>()
  for (const { url } of rows) {
    try {
      hosts.add(siteHost(new URL(url).hostname))
    } catch {
      // A site whose URL is not one cannot be anybody's domain.
    }
  }
  return hosts
}

export interface ProspectFigures {
  /** Sites read, all sources together. */
  sitesRead: number
  prospects: number
  /** Prospects whose site declares their SIREN (R5). */
  proven: number
  /** Prospects with an address published on their own site (R4). */
  withEmail: number
  /** Mini-audits ready to go with an e-mail (P4). */
  audits: number
  /** Prospects who unsubscribed (MAIL-3). */
  opposed: number
}

/** The screen's figures: counts only, no row read. */
export async function prospectFigures(): Promise<ProspectFigures> {
  const supabase = createServiceClient()
  const count = (table: 'lead_domains' | 'leads' | 'lead_audits', column = 'id') =>
    supabase.from(table).select(column, { count: 'exact', head: true })
  const [sitesRead, prospects, proven, withEmail, audits, opposed] = await Promise.all([
    count('lead_domains').not('read_at', 'is', null),
    count('leads'),
    count('leads').eq('match', 'siren'),
    count('leads').not('email', 'is', null),
    count('lead_audits', 'lead_id'),
    count('leads').not('opposed_at', 'is', null),
  ])
  const error = sitesRead.error ?? prospects.error ?? proven.error ?? withEmail.error ?? audits.error ?? opposed.error
  if (error) throw new Error(`prospects illisibles : ${error.message}`)
  return {
    sitesRead: sitesRead.count ?? 0,
    prospects: prospects.count ?? 0,
    proven: proven.count ?? 0,
    withEmail: withEmail.count ?? 0,
    audits: audits.count ?? 0,
    opposed: opposed.count ?? 0,
  }
}
