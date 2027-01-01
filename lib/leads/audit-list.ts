// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the audits, as the operator goes through them (P9h)
// docs/cadrage-leads.md § P9h
// ─────────────────────────────────────────────────────────────────────────────
//
// Until then an audit showed only beside its e-mail, and most have none: without a
// proven gap, no e-mail (A5). The list says what each audit holds, and what is
// missing for an e-mail to come out of it.

import { createServiceClient } from '@/lib/supabase'
import { readPublicUrl } from '@/lib/email/config'
import { passLabel } from '@/lib/schedule/labels'
import { AGENDA } from '@/src/core/domain/schedule/agenda'
import { nthPass } from '@/src/core/domain/schedule/passes'
import { readReport, type AuditReport } from '@/src/core/domain/leads/audit'
import { emailGaps } from '@/src/core/domain/leads/comparison'
import { parisDay } from '@/src/core/domain/leads/collection-days'
import { shopReasons } from '@/src/core/domain/leads/shop-comparison'
import { reasonText } from './audit-rival-text'
import { standingNote } from './forecast'
import { AUDITS_TEXT } from './labels'
import { launchOffers } from './launch-text'
import { auditPreviewUrl, isLeadToken, leadsOrigin } from './links'
import { embedded, type MessageStatus } from './messages'
import { shopGrounds } from './shop-text'
import { leadsToPlace, readStanding, STANDING_COLUMNS, STANDING_QUEUE_LIMIT, type LeadStanding } from './standing-store'

/** `new`: made since the comparison (P9b), the only ones an e-mail comes from; `behind`: a competitor is proven ahead; `shops`: it sells online (P9f); `launch`: the site is about to open (P10); `old`: the others. */
export type AuditView = 'new' | 'behind' | 'shops' | 'launch' | 'old'
export const AUDIT_VIEWS: readonly AuditView[] = ['new', 'behind', 'shops', 'launch', 'old']
export const AUDIT_PAGE_SIZE = 20

/** What an audit is worth today. Text only: the screen gives it its colour. */
export type AuditState =
  | 'launch' | 'behind' | 'even' | 'tonight' | 'awaiting' | 'no_search' | 'closed' | 'old'
  | 'shop_listed' | 'shop_unlisted' | 'shop_waiting' | 'shop_off'

export interface AuditItem {
  leadId: string
  companyName: string
  town: string | null
  domain: string
  auditedAt: string
  /** The prospect opened it. */
  viewedAt: string | null
  state: AuditState
  /** Why no e-mail comes out of it, or what comes next; null when the gaps say it. */
  note: string | null
  /** What the first competitor has more; for a site about to open, what the e-mail offers. */
  gaps: { title: string; detail: string }[]
  /** Google's score of the home on a phone, out of 100. */
  speed: number | null
  standing: LeadStanding | null
  /** The status of its first e-mail; null when there is none. */
  message: MessageStatus | null
  /** The page as the prospect sees it, without counting as an opening. */
  auditUrl: string | null
}

export interface AuditPage {
  items: AuditItem[]
  lastPage: number
  counts: Readonly<Record<AuditView, number>>
}

export interface AuditRow {
  lead_id: string
  domain: string
  token: string
  gaps: number | null
  report: unknown
  audited_at: string
  viewed_at: string | null
  leads: {
    contact_until: string
    lead_companies: { name: string; city: string | null }
    lead_messages: { step: number; status: MessageStatus }[]
    lead_standings: unknown
  }
}

/** Nothing to look for on Google Maps: no customers of a town, or a site that does not say. */
const NO_SEARCH: ReadonlyArray<LeadStanding['outcome']> = ['online', 'agency', 'no_trade', 'no_town']
const PLACED: ReadonlyArray<LeadStanding['outcome']> = ['ranked', 'unranked', 'absent', 'unsure']

/** A shop is compared on Google, whatever its audit was made for (P9f). */
function shopState(outcome: LeadStanding['outcome'], closed: boolean): AuditState {
  if (outcome === 'listed') return 'shop_listed'
  if (outcome === 'unlisted') return 'shop_unlisted'
  if (outcome !== 'waiting') return 'shop_off'
  return closed ? 'closed' : 'shop_waiting'
}

export function auditState(report: AuditReport, gaps: number, standing: LeadStanding | null, contactUntil: string, today: string): AuditState {
  if (report.launch) return 'launch'
  if (standing?.audience === 'shop') return shopState(standing.outcome, contactUntil < today)
  if (report.version === 1) return 'old'
  if (report.place) return gaps > 0 ? 'behind' : 'even'
  if (standing && NO_SEARCH.includes(standing.outcome)) return 'no_search'
  if (contactUntil < today) return 'closed'
  return standing && PLACED.includes(standing.outcome) ? 'tonight' : 'awaiting'
}

export function toAuditItem(row: AuditRow, origin: string | null, placeQueue: readonly string[], now: Date): AuditItem | null {
  const report = readReport(row.report)
  if (!report) return null
  const { leads: lead } = row
  const read = embedded(lead.lead_standings as object | object[] | null)
  // A place read for another site of the same company says nothing of this one.
  const standing = read && 'domain' in read && read.domain === row.domain ? readStanding(read) : null
  const state = auditState(report, row.gaps ?? 0, standing, lead.contact_until, parisDay(now))
  return {
    leadId: row.lead_id,
    companyName: lead.lead_companies.name,
    town: lead.lead_companies.city,
    domain: row.domain,
    auditedAt: row.audited_at,
    viewedAt: row.viewed_at,
    state,
    note: report.launch ? AUDITS_TEXT.launch(report.launch.announced) : noteOf(state, row, report, standing, placeQueue, now),
    gaps: groundsOf(report, state),
    speed: report.test?.speed ?? null,
    standing,
    message: lead.lead_messages.find(({ step }) => step === 1)?.status ?? null,
    auditUrl: origin && isLeadToken(row.token) ? auditPreviewUrl(`${origin}/a/${row.token}`) : null,
  }
}

/** What an e-mail can say of this prospect. */
function groundsOf(report: AuditReport, state: AuditState): AuditItem['gaps'] {
  if (report.launch) return launchOffers(report.launch)
  if (report.shop) return shopGrounds(report)
  return state === 'behind' ? emailGaps(report).map((gap) => reasonText(gap, report)) : []
}

/** Searched on Google: its audit says what an e-mail can say, or is to be made again with what was found. */
function shopNote(row: AuditRow, report: AuditReport, now: Date): string | null {
  if (report.shop) return shopReasons(report) > 0 ? null : AUDITS_TEXT.notes.shop_even
  if (row.leads.contact_until < parisDay(now)) return AUDITS_TEXT.notes.closed
  return AUDITS_TEXT.shopTonight(passLabel(nthPass(AGENDA.night, 1, now), now))
}

function noteOf(state: AuditState, row: AuditRow, report: AuditReport, standing: LeadStanding | null, placeQueue: readonly string[], now: Date): string | null {
  switch (state) {
    case 'launch':
    case 'behind':
      return null
    case 'awaiting':
    case 'shop_waiting':
      return standingNote(row.lead_id, standing, placeQueue, STANDING_QUEUE_LIMIT, now)
    case 'shop_listed':
    case 'shop_unlisted':
      return shopNote(row, report, now)
    case 'tonight':
      return AUDITS_TEXT.tonight(passLabel(nthPass(AGENDA.night, 1, now), now))
    default:
      return AUDITS_TEXT.notes[state]
  }
}

/** The audits of prospects who did not unsubscribe: theirs no longer opens. */
function auditsOf(view: AuditView, columns: string, options: { count: 'exact'; head?: boolean }) {
  const query = createServiceClient().from('lead_audits').select(columns, options).is('leads.opposed_at', null)
  if (view === 'shops') return query.eq('leads.lead_standings.audience', 'shop')
  if (view === 'launch') return query.not('report->>launch', 'is', null)
  // A site about to open counts one reason to write (P10), and it is not a competitor.
  if (view === 'behind') return query.gt('gaps', 0).is('report->>launch', null)
  return view === 'old' ? query.is('gaps', null) : query.not('gaps', 'is', null)
}

async function countOf(view: AuditView): Promise<number> {
  const { count, error } = await auditsOf(view, `lead_id, leads!inner(id${view === 'shops' ? ', lead_standings!inner(audience)' : ''})`, { count: 'exact', head: true })
  if (error) throw new Error(`audits illisibles : ${error.message}`)
  return count ?? 0
}

const columnsOf = (view: AuditView): string =>
  'lead_id, domain, token, gaps, report, audited_at, viewed_at, ' +
  `leads!inner(contact_until, lead_companies!inner(name, city), lead_messages(step, status), lead_standings${view === 'shops' ? '!inner' : ''}(domain, ${STANDING_COLUMNS}))`

/** The most gaps first, then the latest. */
export async function readAuditPage(view: AuditView, page: number, now = new Date()): Promise<AuditPage> {
  const from = (page - 1) * AUDIT_PAGE_SIZE
  const [counted, audits, queue] = await Promise.all([
    Promise.all(AUDIT_VIEWS.map(countOf)),
    auditsOf(view, columnsOf(view), { count: 'exact' })
      .order('gaps', { ascending: false, nullsFirst: false })
      .order('audited_at', { ascending: false })
      .order('lead_id')
      .range(from, from + AUDIT_PAGE_SIZE - 1),
    leadsToPlace(parisDay(now), STANDING_QUEUE_LIMIT),
  ])
  // PGRST103: a page past the last one, from an old link.
  if (audits.error && audits.error.code !== 'PGRST103') throw new Error(`audits illisibles : ${audits.error.message}`)
  const url = readPublicUrl()
  const placeQueue = queue.map(({ leadId }) => leadId)
  const counts = Object.fromEntries(AUDIT_VIEWS.map((item, index) => [item, counted[index]])) as Record<AuditView, number>
  return {
    items: ((audits.data ?? []) as unknown as AuditRow[]).flatMap((row) => toAuditItem(row, url.ok ? leadsOrigin(url.url) : null, placeQueue, now) ?? []),
    lastPage: Math.max(1, Math.ceil(counts[view] / AUDIT_PAGE_SIZE)),
    counts,
  }
}
