// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the validation queue and the operator's gestures
// docs/cadrage-leads.md MAIL-4, MAIL-6, MAIL-7, MAIL-8, R7 (P5), SUIV-1, SUIV-4 (P6)
// ─────────────────────────────────────────────────────────────────────────────
//
// Every night prepares the e-mails that may leave (`lead_prepare_messages`,
// migration 038: the only place the sequence of R7 is written). Nothing leaves
// before the operator validates it here. A ready e-mail is rendered live from
// the frozen audit and the signature of Paramètres; validating it FREEZES the
// rendering — subject, HTML, text, headers — and that exact e-mail is what the
// sending pass sends. The queue shows it as the prospect will see it.
//
// The gestures are conditional writes (`… where status = 'ready'`): a row that
// moved meanwhile answers `changed`, and the console reloads, never overwrites.

import { readPublicUrl } from '@/lib/email/config'
import type { OutgoingEmail } from '@/lib/email/templates'
import { prospectSignature } from '@/lib/settings/values'
import { createServiceClient } from '@/lib/supabase'
import { readReport } from '@/src/core/domain/leads/audit'
import { emailGaps } from '@/src/core/domain/leads/comparison'
import { parisDay } from '@/src/core/domain/leads/collection-days'
import type { MatchLevel } from '@/src/core/domain/leads/qualification'
import type { PauseReason, SendingFigures } from '@/src/core/domain/leads/sending'
import type { Signature } from '@/src/core/domain/leads/signature'
import type { SiteClass } from '@/src/core/domain/leads/site'
import { reasonText } from './audit-rival-text'
import { renderProspectEmail, renderReminderEmail } from './email'
import { launchOffers } from './launch-text'
import { shopGrounds } from './shop-text'
import { auditPreviewUrl, leadsOrigin, previewHtml, prospectLinks } from './links'
import { blockedNote, standingNote } from './forecast'
import { leadsToPlace, readStanding, STANDING_COLUMNS, STANDING_QUEUE_LIMIT, type LeadStanding } from './standing-store'

export type MessageStatus = 'ready' | 'validated' | 'sending' | 'sent' | 'discarded' | 'expired' | 'failed'
export type MessageOutcome = 'replied' | 'bounced' | 'complained' | 'client' | 'declined'
/** What the operator records on a sent e-mail (MAIL-8, SUIV-4); Brevo reports the rest. */
export type OperatorOutcome = 'replied' | 'client' | 'declined'
/** Who validated: the operator, or a segment sending on its own (SUIV-3). */
export type ValidatedBy = 'operator' | 'segment'
export type QueueView = 'ready' | 'validated' | 'sent'

export const QUEUE_VIEWS: readonly QueueView[] = ['ready', 'validated', 'sent']
export const QUEUE_PAGE_SIZE = 20

/** Echoed by Brevo's webhook as `X-Mailin-custom`: how a bounce finds its message. */
export const BREVO_MESSAGE_PREFIX = 'cnx-lead:'
export const BREVO_TAG = 'prospection'

// ─── One message, as the queue and the gestures read it ─────────────────────

export interface MessageRow {
  id: string
  step: 1 | 2
  status: MessageStatus
  outcome: MessageOutcome | null
  company_label: string | null
  subject_label: string | null
  subject: string | null
  /** Frozen at the validation, like the subject. */
  html: string | null
  error: string | null
  validated_at: string | null
  sent_at: string | null
  outcome_at: string | null
  lead_id: string
  domain: string | null
  match: MatchLevel | null
  site_class: SiteClass | null
  email: string | null
  email_page: string | null
  score: number
  contact_until: string
  name: string
  city: string | null
  activity: string | null
  audit_token: string | null
  unsubscribe_token: string | null
  report: unknown
  validated_by: ValidatedBy | null
  /** When the prospect first opened the audit page. */
  viewed_at: string | null
  standing: LeadStanding | null
}

export interface QueueMessage {
  id: string
  step: 1 | 2
  status: MessageStatus
  outcome: MessageOutcome | null
  companyName: string
  companyLabel: string | null
  subjectLabel: string | null
  town: string | null
  activity: string | null
  leadId: string
  domain: string | null
  match: MatchLevel | null
  siteClass: SiteClass | null
  email: string | null
  emailPage: string | null
  score: number
  contactUntil: string
  /** Its site is about to open: `gaps` is then what the e-mail offers (P10). */
  launch: boolean
  /** What the first competitor has more, the only gaps an e-mail may name (A5); null without an audit. */
  gaps: { title: string; detail: string }[] | null
  /** The audit as the prospect will see it, without counting as an opening; null without one. */
  auditUrl: string | null
  /** What will leave, with the operator's links: rendered now for a ready e-mail, the frozen one afterwards. */
  preview: { subject: string; html: string } | null
  /** Why a ready e-mail cannot be rendered (no gap, no signature, no address): it cannot be validated either. */
  previewError: string | null
  error: string | null
  validatedAt: string | null
  validatedBy: ValidatedBy | null
  sentAt: string | null
  outcomeAt: string | null
  auditViewedAt: string | null
  /** Its place on Google Maps and who is first (P9a); null until it was looked for. */
  standing: LeadStanding | null
  /** When its place will be looked for, while it is not known. */
  standingNote: string | null
  /** Its audit must be made again and cannot be yet: why, and until when. Nothing to validate meanwhile. */
  blockedNote: string | null
}

export interface Corrections {
  companyLabel: string | null
  subjectLabel: string | null
}

/** The prospecting origin of the links, or why there is none. */
function prospectOrigin(): { ok: true; origin: string } | { ok: false; reason: string } {
  const url = readPublicUrl()
  return url.ok ? { ok: true, origin: leadsOrigin(url.url) } : url
}

/** The e-mail a message would send now, with these corrections. Throws what is missing. */
export function renderMessage(row: MessageRow, corrections: Corrections, origin: string, signature: Signature | null): OutgoingEmail {
  const report = readReport(row.report)
  if (!row.email) throw new Error('le prospect n’a plus d’adresse')
  if (!row.audit_token || !row.unsubscribe_token || !report || !row.domain) throw new Error('l’audit du site manque')
  // Built before P9b, without any competitor: the night builds it again, unless the site cannot be read.
  if (report.version === 1) throw new Error('l’audit de ce site doit être refait')
  const input = {
    to: row.email,
    companyName: corrections.companyLabel ?? row.name,
    domain: row.domain,
    report,
    links: prospectLinks(origin, { token: row.audit_token, unsubscribeToken: row.unsubscribe_token }),
    signature,
    subject: corrections.subjectLabel,
  }
  return row.step === 2 ? renderReminderEmail(input) : renderProspectEmail(input)
}

/** What the e-mail stands on: what CNX can prepare for a site about to open, else the proven gaps. */
function groundsOf(row: MessageRow): Pick<QueueMessage, 'launch' | 'gaps'> {
  const report = readReport(row.report)
  if (report?.launch) return { launch: true, gaps: launchOffers(report.launch) }
  if (report?.shop) return { launch: false, gaps: shopGrounds(report) }
  return { launch: false, gaps: report && emailGaps(report).map((gap) => reasonText(gap, report)) }
}

function auditUrlOf(row: MessageRow, origin: string | null): string | null {
  if (!origin || !row.audit_token || !row.unsubscribe_token) return null
  return auditPreviewUrl(prospectLinks(origin, { token: row.audit_token, unsubscribeToken: row.unsubscribe_token }).audit)
}

/** Its audit dates from before the comparison (P9b): the next night makes it again, unless the site cannot be read. */
const isBlocked = (row: MessageRow): boolean => row.status === 'ready' && readReport(row.report)?.version === 1

/** A first e-mail whose place on Maps is still to be read. */
const awaitsPlace = (row: MessageRow): boolean =>
  row.status === 'ready' && row.step === 1 && (row.standing === null || row.standing.outcome === 'waiting') && !isBlocked(row)

/** A shop about to open is not looked for on Google: its audit is another (P10). */
const isShopAboutToOpen = (row: MessageRow): boolean => row.standing?.audience === 'shop' && groundsOf(row).launch

function toQueueMessage(row: MessageRow, origin: string | null, signature: Signature | null, placeQueue: readonly string[], now: Date): QueueMessage {
  const blocked = isBlocked(row)
  let preview: QueueMessage['preview'] = row.subject && row.html ? { subject: row.subject, html: previewHtml(row.html) } : null
  let previewError: string | null = null
  if (row.status === 'ready' && !blocked) {
    try {
      if (!origin) throw new Error('APP_PUBLIC_URL absente du serveur')
      const email = renderMessage(row, { companyLabel: row.company_label, subjectLabel: row.subject_label }, origin, signature)
      preview = { subject: email.subject, html: previewHtml(email.html) }
    } catch (error) {
      previewError = error instanceof Error ? error.message : String(error)
    }
  }
  return {
    id: row.id,
    step: row.step,
    status: row.status,
    outcome: row.outcome,
    companyName: row.name,
    companyLabel: row.company_label,
    subjectLabel: row.subject_label,
    town: row.city,
    activity: row.activity,
    leadId: row.lead_id,
    domain: row.domain,
    match: row.match,
    siteClass: row.site_class,
    email: row.email,
    emailPage: row.email_page,
    score: row.score,
    contactUntil: row.contact_until,
    ...groundsOf(row),
    auditUrl: auditUrlOf(row, origin),
    preview,
    previewError,
    error: row.error,
    validatedAt: row.validated_at,
    validatedBy: row.validated_by,
    sentAt: row.sent_at,
    outcomeAt: row.outcome_at,
    auditViewedAt: row.viewed_at,
    standing: row.standing,
    standingNote: awaitsPlace(row) && !isShopAboutToOpen(row) ? standingNote(row.lead_id, row.standing, placeQueue, STANDING_QUEUE_LIMIT, now) : null,
    blockedNote: blocked ? blockedNote(row.site_class, row.contact_until, now) : null,
  }
}

// ─── Reading the queue ───────────────────────────────────────────────────────

export interface QueuePage {
  items: QueueMessage[]
  lastPage: number
  counts: MessageCounts
}

/** How many e-mails each view holds. `ready` leaves out the `blocked` ones: listed with them, but nobody can validate them. */
export type MessageCounts = Readonly<Record<QueueView | 'blocked', number>>

export async function messageCounts(): Promise<MessageCounts> {
  const supabase = createServiceClient()
  const [counts, waiting] = await Promise.all([
    supabase.rpc('lead_message_counts').single(),
    // No count of gaps: an audit from before the comparison (migration 053).
    supabase
      .from('lead_messages')
      .select('id, leads!inner(lead_audits!inner(gaps))', { count: 'exact', head: true })
      .eq('status', 'ready')
      .is('leads.lead_audits.gaps', null),
  ])
  const error = counts.error ?? waiting.error
  if (error) throw new Error(`file d’envoi illisible : ${error.message}`)
  const totals = counts.data as { ready: number; validated: number; sent: number }
  const blocked = waiting.count ?? 0
  return { ready: totals.ready - blocked, blocked, validated: totals.validated, sent: totals.sent }
}

export async function readMessageQueue(view: QueueView, page: number, now = new Date()): Promise<QueuePage> {
  const [queue, counts] = await Promise.all([
    createServiceClient().rpc('lead_message_queue', { p_view: view, p_offset: (page - 1) * QUEUE_PAGE_SIZE, p_limit: QUEUE_PAGE_SIZE }),
    messageCounts(),
  ])
  if (queue.error) throw new Error(`file d’envoi illisible : ${queue.error.message}`)
  const rows = (queue.data ?? []) as (Omit<MessageRow, keyof PageExtras> & { total: number })[]
  const [extras, signature] = await Promise.all([readPageExtras(rows.map((row) => row.id)), prospectSignature()])
  const origin = prospectOrigin()
  const full = rows.map((row) => ({ ...row, ...(extras.get(row.id) ?? NO_EXTRAS) }))
  const placeQueue = full.some(awaitsPlace) ? (await leadsToPlace(parisDay(now), STANDING_QUEUE_LIMIT)).map(({ leadId }) => leadId) : []
  const items = full.map((row) => toQueueMessage(row, origin.ok ? origin.origin : null, signature, placeQueue, now))
  return {
    // Those that ask something of the operator first.
    items: [...items.filter((item) => item.blockedNote === null), ...items.filter((item) => item.blockedNote !== null)],
    lastPage: Math.max(1, Math.ceil(Number(rows[0]?.total ?? 0) / QUEUE_PAGE_SIZE)),
    counts,
  }
}

/**
 * What the queue of 038 does not return: who validated, when the audit was first
 * opened (P6), the place on Maps (P9a), the frozen e-mail as it looks (P9c).
 */
type PageExtras = Pick<MessageRow, 'validated_by' | 'viewed_at' | 'standing' | 'html'>
const NO_EXTRAS: PageExtras = { validated_by: null, viewed_at: null, standing: null, html: null }

interface ExtrasRow {
  id: string
  validated_by: ValidatedBy | null
  html: string | null
  leads: { lead_audits: { viewed_at: string | null } | { viewed_at: string | null }[] | null; lead_standings: unknown }
}

/** A one-to-one embedding comes as an object; an older API would send a list. */
export const embedded = <T>(value: T | T[] | null): T | null => (Array.isArray(value) ? (value[0] ?? null) : value)

/** One read for the whole page, never one per message. */
async function readPageExtras(ids: readonly string[]): Promise<Map<string, PageExtras>> {
  if (ids.length === 0) return new Map()
  const { data, error } = await createServiceClient()
    .from('lead_messages')
    .select(`id, validated_by, html, leads!inner(lead_audits(viewed_at), lead_standings(${STANDING_COLUMNS}))`)
    .in('id', [...ids])
  if (error) throw new Error(`file d’envoi illisible : ${error.message}`)
  return new Map(
    ((data ?? []) as unknown as ExtrasRow[]).map((row) => [row.id, {
      validated_by: row.validated_by,
      html: row.html,
      viewed_at: embedded(row.leads.lead_audits)?.viewed_at ?? null,
      standing: readStanding(embedded(row.leads.lead_standings)),
    }]),
  )
}

interface EmbeddedMessage {
  id: string
  step: 1 | 2
  status: MessageStatus
  outcome: MessageOutcome | null
  company_label: string | null
  subject_label: string | null
  leads: {
    id: string
    domain: string | null
    match: MatchLevel | null
    site_class: SiteClass | null
    email: string | null
    email_page: string | null
    score: number
    contact_until: string
    lead_companies: { name: string; city: string | null; activity: string | null }
    lead_audits: AuditJoin | AuditJoin[] | null
  }
}

interface AuditJoin {
  token: string
  unsubscribe_token: string
  report: unknown
}

/** One message by its id, in the queue's shape; null when there is none. */
async function readMessage(id: string): Promise<MessageRow | null> {
  const { data, error } = await createServiceClient()
    .from('lead_messages')
    .select(
      'id, step, status, outcome, company_label, subject_label, ' +
        'leads!inner(id, domain, match, site_class, email, email_page, score, contact_until, ' +
        'lead_companies!inner(name, city, activity), lead_audits(token, unsubscribe_token, report))',
    )
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(`message illisible : ${error.message}`)
  const row = data as EmbeddedMessage | null
  if (!row) return null
  const audit = embedded(row.leads.lead_audits)
  return {
    id: row.id,
    step: row.step,
    status: row.status,
    outcome: row.outcome,
    company_label: row.company_label,
    subject_label: row.subject_label,
    subject: null,
    html: null,
    error: null,
    validated_at: null,
    sent_at: null,
    outcome_at: null,
    lead_id: row.leads.id,
    domain: row.leads.domain,
    match: row.leads.match,
    site_class: row.leads.site_class,
    email: row.leads.email,
    email_page: row.leads.email_page,
    score: row.leads.score,
    contact_until: row.leads.contact_until,
    name: row.leads.lead_companies.name,
    city: row.leads.lead_companies.city,
    activity: row.leads.lead_companies.activity,
    audit_token: audit?.token ?? null,
    unsubscribe_token: audit?.unsubscribe_token ?? null,
    report: audit?.report ?? null,
    validated_by: null,
    viewed_at: null,
    standing: null,
  }
}

// ─── The gestures ────────────────────────────────────────────────────────────

export type GestureOutcome =
  | { kind: 'done'; status: MessageStatus }
  | { kind: 'not_found' }
  | { kind: 'changed' }
  | { kind: 'problem'; message: string }

/** MAIL-4: validates a ready e-mail, with the operator's corrections; freezes what will leave. */
export async function validateMessage(id: string, corrections: Corrections, by: ValidatedBy = 'operator'): Promise<GestureOutcome> {
  const row = await readMessage(id)
  if (!row) return { kind: 'not_found' }
  if (row.status !== 'ready') return { kind: 'changed' }
  const origin = prospectOrigin()
  if (!origin.ok) return { kind: 'problem', message: origin.reason }

  let email: OutgoingEmail
  try {
    email = renderMessage(row, corrections, origin.origin, await prospectSignature())
  } catch (error) {
    return { kind: 'problem', message: error instanceof Error ? error.message : String(error) }
  }

  const { data, error } = await createServiceClient()
    .from('lead_messages')
    .update({
      status: 'validated',
      company_label: corrections.companyLabel,
      subject_label: corrections.subjectLabel,
      domain: row.domain,
      subject: email.subject,
      html: email.html,
      body_text: email.text,
      headers: { ...email.headers, 'X-Mailin-custom': `${BREVO_MESSAGE_PREFIX}${row.id}`, 'X-Mailin-Tag': BREVO_TAG },
      validated_at: new Date().toISOString(),
      validated_by: by,
      error: null,
    })
    .eq('id', id)
    .eq('status', 'ready')
    .select('id')
  if (error) throw new Error(`validation non enregistrée : ${error.message}`)
  return (data ?? []).length === 1 ? { kind: 'done', status: 'validated' } : { kind: 'changed' }
}

/** MAIL-4: sets an e-mail aside, ready or validated; it never leaves. */
export async function discardMessage(id: string): Promise<GestureOutcome> {
  const { data, error } = await createServiceClient()
    .from('lead_messages')
    .update({ status: 'discarded' })
    .eq('id', id)
    .in('status', ['ready', 'validated'])
    .select('id')
  if (error) throw new Error(`message non écarté : ${error.message}`)
  if ((data ?? []).length === 1) return { kind: 'done', status: 'discarded' }
  return (await readMessage(id)) ? { kind: 'changed' } : { kind: 'not_found' }
}

/** Besides none, the outcome each one may replace: a client or a refusal often follows an answer. */
const REPLACES: Readonly<Record<OperatorOutcome, readonly MessageOutcome[]>> = {
  replied: [],
  client: ['replied'],
  declined: ['replied'],
}

/**
 * MAIL-8, SUIV-4: the prospect answered, became a client or said no. The
 * sequence stops there (R7): a reminder still waiting expires.
 */
export async function markOutcome(id: string, outcome: OperatorOutcome): Promise<GestureOutcome> {
  const supabase = createServiceClient()
  const previous = REPLACES[outcome]
  let query = supabase
    .from('lead_messages')
    .update({ outcome, outcome_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'sent')
  query = previous.length > 0 ? query.or(`outcome.is.null,outcome.in.(${previous.join(',')})`) : query.is('outcome', null)
  const { data, error } = await query.select('lead_id, step')
  if (error) throw new Error(`suite non enregistrée : ${error.message}`)
  const marked = (data ?? []) as { lead_id: string; step: number }[]
  if (marked.length !== 1) return (await readMessage(id)) ? { kind: 'changed' } : { kind: 'not_found' }

  const { error: expireError } = await supabase
    .from('lead_messages')
    .update({ status: 'expired' })
    .eq('lead_id', marked[0].lead_id)
    .gt('step', marked[0].step)
    .in('status', ['ready', 'validated'])
  // The sending pass checks it again before anything leaves: the answer is recorded, say the rest.
  if (expireError) console.warn(`[leads] relance non expirée (prospect ${marked[0].lead_id}) : ${expireError.message}`)
  return { kind: 'done', status: 'sent' }
}

// ─── The pauses (MAIL-6) ─────────────────────────────────────────────────────

export interface SendingPause {
  reason: PauseReason
  startedAt: string
  figures: SendingFigures | null
}

export async function currentPause(): Promise<SendingPause | null> {
  const { data, error } = await createServiceClient()
    .from('lead_sending_pauses')
    .select('reason, started_at, figures')
    .is('ended_at', null)
    .maybeSingle()
  if (error) throw new Error(`pause illisible : ${error.message}`)
  const row = data as { reason: PauseReason; started_at: string; figures: SendingFigures | null } | null
  return row ? { reason: row.reason, startedAt: row.started_at, figures: row.figures } : null
}

/** Opens a pause; one already open stays as it is (the first reason is the one to read). */
export async function pauseSending(reason: PauseReason, figures: SendingFigures | null = null): Promise<void> {
  const { error } = await createServiceClient().from('lead_sending_pauses').insert({ reason, figures })
  // 23505: a pause is already open (lead_sending_pauses_one_open).
  if (error && error.code !== '23505') throw new Error(`pause non enregistrée : ${error.message}`)
}

export async function resumeSending(): Promise<void> {
  const { error } = await createServiceClient()
    .from('lead_sending_pauses')
    .update({ ended_at: new Date().toISOString() })
    .is('ended_at', null)
  if (error) throw new Error(`reprise non enregistrée : ${error.message}`)
}

// ─── The figures of the sending ──────────────────────────────────────────────

export interface SendingWindow extends SendingFigures {
  replied: number
  /** The very first send, ever: the daily cap climbs from that day (R10). */
  firstSentAt: string | null
}

export async function sendingFigures(since: string): Promise<SendingWindow> {
  const { data, error } = await createServiceClient().rpc('lead_sending_figures', { p_since: since }).single()
  if (error) throw new Error(`envois illisibles : ${error.message}`)
  const row = data as { sent: number; bounced: number; complained: number; replied: number; first_sent_at: string | null }
  return { sent: row.sent, bounced: row.bounced, complained: row.complained, replied: row.replied, firstSentAt: row.first_sent_at }
}
