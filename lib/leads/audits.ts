// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the nightly mini-audits
// docs/cadrage-leads.md AUD-1, AUD-2, R12, § 4.5, § 4.6 (P4)
// ─────────────────────────────────────────────────────────────────────────────
//
// Run right after the qualification (lib/scheduler/cron.ts, 1 h 30): every
// prospect we can write to — an address published on its site, a contact
// window not yet past — and without an audit of its current site gets one.
// Its home and sitemap are read once, through the network guard (R12), by the
// same robot as the qualification (CNXBot, robots.txt respected); the report
// is frozen in lead_audits with two tokens, the page's and the unsubscribe's.
//
// A site that cannot be read tonight (closed, down) gets no audit, and comes
// back tomorrow while its window lasts. Same switch as the collection (§ 4.6);
// nothing here sends anything, and the outcome is figures (R14).

import { auditSite } from '@/src/adapters/leads/site-reader'
import { buildReport, type AuditReport, type SiteObservation } from '@/src/core/domain/leads/audit'
import { parisDay } from '@/src/core/domain/leads/collection-days'
import { pageSubjects } from '@/src/core/domain/leads/subjects'
import { createServiceClient } from '@/lib/supabase'
import { prospectionSettings, type ProspectionSettings } from '@/lib/settings/values'
import { newLeadToken } from './links'
import { inPool } from './pool'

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
  name: string
  city: string | null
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
  | { status: 'done'; audited: number; unreadable: number }
  | { status: 'failed'; audited: number; message: string }

export interface AuditDeps {
  settings(): Promise<ProspectionSettings>
  leadsToAudit(today: string, limit: number): Promise<LeadToAudit[]>
  auditSite(siteUrl: string, company: { city: string | null }): Promise<SiteObservation | null>
  saveAudits(audits: readonly NewAudit[]): Promise<void>
  newToken(): string
  now(): Date
}

// ─── Storage ─────────────────────────────────────────────────────────────────

interface DueRow {
  lead_id: string
  domain: string
  site_url: string
  name: string
  city: string | null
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
    name: row.name,
    city: row.city,
    activity: row.activity,
  }))
}

/** One write per batch; an audit made again keeps its tokens (`lead_save_audits`). */
export async function saveAudits(audits: readonly NewAudit[]): Promise<void> {
  if (audits.length === 0) return
  const { error } = await createServiceClient().rpc('lead_save_audits', {
    p_audits: audits.map((audit) => ({
      lead_id: audit.leadId,
      domain: audit.domain,
      token: audit.token,
      unsubscribe_token: audit.unsubscribeToken,
      report: audit.report,
    })),
  })
  if (error) throw new Error(`audits non enregistrés : ${error.message}`)
}

// ─── The night's run ─────────────────────────────────────────────────────────

const defaultDeps: AuditDeps = {
  settings: prospectionSettings,
  leadsToAudit,
  auditSite: (siteUrl, company) => auditSite(siteUrl, company),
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
  try {
    const leads = await deps.leadsToAudit(today, AUDITS_PER_RUN)
    for (let start = 0; start < leads.length; start += AUDIT_SAVE_BATCH) {
      const chunk = leads.slice(start, start + AUDIT_SAVE_BATCH)
      // auditSite answers null for what it cannot read; a throw is a bug, kept to its site.
      const observations = await inPool(chunk, AUDIT_CONCURRENCY, (lead) => deps.auditSite(lead.siteUrl, { city: lead.city }).catch(() => null))
      const audits: NewAudit[] = []
      chunk.forEach((lead, index) => {
        const observation = observations[index]
        if (!observation) {
          unreadable += 1
          return
        }
        audits.push({
          leadId: lead.leadId,
          domain: lead.domain,
          token: deps.newToken(),
          unsubscribeToken: deps.newToken(),
          report: buildReport(observation, pageSubjects(lead.activity, lead.city), today),
        })
      })
      await deps.saveAudits(audits)
      audited += audits.length
    }
    return { status: 'done', audited, unreadable }
  } catch (error) {
    return { status: 'failed', audited, message: error instanceof Error ? error.message : String(error) }
  }
}
