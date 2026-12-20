// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what the public pages read and write, by token
// docs/cadrage-leads.md AUD-3, MAIL-3, R1, R11, R14, § 4.5 (P4)
// ─────────────────────────────────────────────────────────────────────────────
//
// The ONLY door of the two public pages to the database. A token opens one
// audit, or one prospect's unsubscribe, and nothing else; a token of the wrong
// shape never reaches the database; an unknown one is `null`, which the pages
// turn into a 404.
//
// The audit page shows the report frozen the night it was built — never a new
// crawl at the prospect's click. Its first opening is dated (P6 counts the
// audits seen); a link scanner opening it too is a known limit of that figure.
//
// Unsubscribing is final (MAIL-3): the fingerprint of the address and the
// company's number go on the opposition list (031), which is never purged, and
// the address is erased from the prospect at once (R11). The prospect row
// stays, without an address, so that its page can say it is done; the next
// qualification finds the company opposed and removes it.

import { maskEmail } from '@/lib/client-space/email-preference'
import { createServiceClient } from '@/lib/supabase'
import { readReport, type AuditReport } from '@/src/core/domain/leads/audit'
import { normalizeSiren } from '@/src/core/domain/leads/suppression'
import { isLeadToken } from './links'
import { suppress } from './suppressions'

export interface PublicAudit {
  companyName: string
  town: string | null
  domain: string
  report: AuditReport
  unsubscribeToken: string
}

interface AuditRow {
  domain: string
  report: unknown
  viewed_at: string | null
  unsubscribe_token: string
  leads: { opposed_at: string | null; lead_companies: { name: string; city: string | null } }
}

/** The audit a token opens; null for an unknown token, or a prospect who unsubscribed. */
export async function publicAudit(token: string): Promise<PublicAudit | null> {
  if (!isLeadToken(token)) return null
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from('lead_audits')
    .select('domain, report, viewed_at, unsubscribe_token, leads!inner(opposed_at, lead_companies!inner(name, city))')
    .eq('token', token)
    .maybeSingle()
  if (error) throw new Error(`audit illisible : ${error.message}`)
  const row = data as AuditRow | null
  if (!row || row.leads.opposed_at !== null) return null
  const report = readReport(row.report)
  if (!report) return null

  if (row.viewed_at === null) {
    const { error: viewError } = await supabase.from('lead_audits').update({ viewed_at: new Date().toISOString() }).eq('token', token).is('viewed_at', null)
    // The page matters more than the figure: it is shown, and the error said once in the server's log.
    if (viewError) console.warn(`[leads] audit ouvert, date non enregistrée : ${viewError.message}`)
  }

  return {
    companyName: row.leads.lead_companies.name,
    town: row.leads.lead_companies.city,
    domain: row.domain,
    report,
    unsubscribeToken: row.unsubscribe_token,
  }
}

// ─── Unsubscribing ───────────────────────────────────────────────────────────

export interface UnsubscribeState {
  /** The address it stops, masked; null once erased. */
  maskedEmail: string | null
  done: boolean
}

interface ProspectRow {
  id: string
  siren: string
  email: string | null
  opposed_at: string | null
}

async function prospectOf(token: string): Promise<ProspectRow | null> {
  if (!isLeadToken(token)) return null
  const { data, error } = await createServiceClient()
    .from('lead_audits')
    .select('leads!inner(id, siren, email, opposed_at)')
    .eq('unsubscribe_token', token)
    .maybeSingle()
  if (error) throw new Error(`désinscription illisible : ${error.message}`)
  return (data as { leads: ProspectRow } | null)?.leads ?? null
}

function stateOf(prospect: ProspectRow): UnsubscribeState {
  return { maskedEmail: prospect.email ? maskEmail(prospect.email) : null, done: prospect.opposed_at !== null }
}

/** What the unsubscribe page shows; null for an unknown token. Changes nothing. */
export async function unsubscribeState(token: string): Promise<UnsubscribeState | null> {
  const prospect = await prospectOf(token)
  return prospect ? stateOf(prospect) : null
}

/** Unsubscribes for good; null for an unknown token. A second call changes nothing. */
export async function unsubscribe(token: string): Promise<UnsubscribeState | null> {
  const prospect = await prospectOf(token)
  if (!prospect) return null
  if (prospect.opposed_at !== null) return stateOf(prospect)

  // The list first: should the erasure fail, nothing will be sent to this address or company again anyway.
  if (prospect.email) await suppress('email', prospect.email, 'opposition')
  // A number INSEE built without its check key (a few public bodies) cannot be listed; its address is.
  if (normalizeSiren(prospect.siren)) await suppress('siren', prospect.siren, 'opposition')

  const { error } = await createServiceClient()
    .from('leads')
    .update({ email: null, email_page: null, opposed_at: new Date().toISOString() })
    .eq('id', prospect.id)
  // R14: the error is the database's, never the address.
  if (error) throw new Error(`désinscription non enregistrée : ${error.message}`)
  return { maskedEmail: null, done: true }
}
