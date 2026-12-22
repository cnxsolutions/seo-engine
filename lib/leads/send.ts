// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — preparing the e-mails at night, sending the validated ones by day
// docs/cadrage-leads.md MAIL-4 to MAIL-7, R1, R7, R10, R14, § 4.6 (P5)
// ─────────────────────────────────────────────────────────────────────────────
//
// The night (after the audits) prepares what may leave: a first e-mail inside
// the contact window, a reminder at J+6 (`lead_prepare_messages`, 038). The
// day, every ten minutes on weekdays from 9:00 to 18:00, a pass sends what the
// operator validated, a few at a time, under the daily cap (R10).
//
// Nothing leaves without, all at once: the prospecting switch on, the
// prospecting's own SMTP (never the clients'), the webhook secret that lets
// Brevo pause the sending, no pause open. Right before each e-mail, R1 again:
// the opposition list (address and company), and the client sites.
//
// At most once, not at least once: a message is claimed (`sending`) before it
// leaves; a pass that dies right after the SMTP accepted it leaves it there,
// and the next pass marks it failed — to check in Brevo — instead of sending
// it a second time. A prospect written to twice is worse than one not at all.

import { readEmailConfig, type EmailConfigResult } from '@/lib/email/config'
import { createSmtpMailer, type Mailer } from '@/lib/email/mailer'
import { leadsWebhookSecret, prospectingEmailValues, prospectionSettings, type ProspectionSettings } from '@/lib/settings/values'
import { createServiceClient } from '@/lib/supabase'
import { parisDay } from '@/src/core/domain/leads/collection-days'
import { dailyCap, parisMidnight, passAllowance, rateWindowStart, withoutAddresses } from '@/src/core/domain/leads/sending'
import { siteHost } from '@/src/core/domain/leads/site'
import { currentPause, sendingFigures, type SendingPause, type SendingWindow } from './messages'
import { clientHosts } from './prospects'
import { isSuppressed, type SuppressionTarget } from './suppressions'
import { autoValidate, guardSegments } from './tracking'

/** A claimed message still `sending` after this long was cut short: failed, never sent again. */
export const STALE_SENDING_MS = 15 * 60 * 1000
/** A message the SMTP refused this many times is given up. */
export const MAX_ATTEMPTS = 5

// ─── The night: preparing ────────────────────────────────────────────────────

export type PrepareOutcome =
  | { status: 'off' }
  | { status: 'done'; firstReady: number; remindersReady: number; expired: number; reset: number }
  | { status: 'failed'; message: string }

export interface PrepareDeps {
  settings(): Promise<ProspectionSettings>
  prepare(today: string): Promise<{ firstReady: number; remindersReady: number; expired: number; reset: number }>
  now(): Date
}

/** The night's preparation in the database (`lead_prepare_messages`). */
export async function prepareQueue(today: string) {
  const { data, error } = await createServiceClient().rpc('lead_prepare_messages', { p_today: today }).single()
  if (error) throw new Error(`file d’envoi non préparée : ${error.message}`)
  const row = data as { first_ready: number; reminders_ready: number; expired: number; reset: number }
  return { firstReady: row.first_ready, remindersReady: row.reminders_ready, expired: row.expired, reset: row.reset }
}

export async function prepareMessages(
  deps: PrepareDeps = { settings: prospectionSettings, prepare: prepareQueue, now: () => new Date() },
): Promise<PrepareOutcome> {
  if (!(await deps.settings()).enabled) return { status: 'off' }
  try {
    return { status: 'done', ...(await deps.prepare(parisDay(deps.now()))) }
  } catch (error) {
    return { status: 'failed', message: error instanceof Error ? error.message : String(error) }
  }
}

// ─── The day: sending ────────────────────────────────────────────────────────

export interface SendableMessage {
  id: string
  leadId: string
  step: number
  siren: string
  email: string
  domain: string
  subject: string
  html: string
  text: string
  headers: Record<string, string>
}

export type SendOff = 'disabled' | 'no_smtp' | 'no_webhook' | 'paused'

export type SendOutcome =
  | { status: 'off'; reason: SendOff; detail?: string }
  | { status: 'done'; sent: number; excluded: number; failed: number; cap: number; sentToday: number; autoValidated: number }
  | { status: 'stopped'; sent: number; excluded: number; failed: number; message: string; autoValidated: number }

export interface SendDeps {
  settings(): Promise<ProspectionSettings>
  emailConfig(): Promise<EmailConfigResult>
  webhookSecret(): Promise<string | null>
  pause(): Promise<SendingPause | null>
  figures(since: string): Promise<SendingWindow>
  toSend(today: string, limit: number): Promise<SendableMessage[]>
  clientHosts(): Promise<Set<string>>
  isSuppressed(target: SuppressionTarget): Promise<boolean>
  /** Takes a validated message for this pass; its attempt number, or null when another state holds it. */
  claim(id: string): Promise<number | null>
  markSent(id: string, at: Date): Promise<void>
  release(id: string, status: 'validated' | 'failed' | 'expired', error: string): Promise<void>
  failStale(before: Date): Promise<number>
  mailer(config: Extract<EmailConfigResult, { ok: true }>['config']): Mailer
  /** SUIV-3: sends the troubled automatic segments back to the operator, validates the others' e-mails; how many. */
  automatic(): Promise<number>
  now(): Date
}

interface SendRow {
  id: string
  lead_id: string
  step: number
  siren: string
  email: string
  domain: string
  subject: string
  html: string
  body_text: string
  headers: Record<string, string>
}

const messages = () => createServiceClient().from('lead_messages')

/** The real ones: the database, the settings, the SMTP. Exported for the integration test. */
export const defaultSendDeps: SendDeps = {
  settings: prospectionSettings,
  emailConfig: async () => readEmailConfig({ ...(await prospectingEmailValues()), operatorEmail: '' }),
  webhookSecret: leadsWebhookSecret,
  pause: currentPause,
  figures: sendingFigures,
  async toSend(today, limit) {
    const { data, error } = await createServiceClient().rpc('lead_messages_to_send', { p_today: today, p_limit: limit })
    if (error) throw new Error(`messages à envoyer illisibles : ${error.message}`)
    return ((data ?? []) as SendRow[]).map((row) => ({
      id: row.id,
      leadId: row.lead_id,
      step: row.step,
      siren: row.siren,
      email: row.email,
      domain: row.domain,
      subject: row.subject,
      html: row.html,
      text: row.body_text,
      headers: row.headers,
    }))
  },
  clientHosts,
  isSuppressed,
  async claim(id) {
    const { data: current, error: readError } = await messages().select('attempts').eq('id', id).eq('status', 'validated').maybeSingle()
    if (readError) throw new Error(`message illisible : ${readError.message}`)
    if (!current) return null
    const attempts = (current as { attempts: number }).attempts + 1
    const { data, error } = await messages().update({ status: 'sending', attempts }).eq('id', id).eq('status', 'validated').select('id')
    if (error) throw new Error(`message non réservé : ${error.message}`)
    return (data ?? []).length === 1 ? attempts : null
  },
  async markSent(id, at) {
    const { error } = await messages().update({ status: 'sent', sent_at: at.toISOString(), error: null }).eq('id', id).eq('status', 'sending')
    if (error) throw new Error(`envoi non enregistré : ${error.message}`)
  },
  async release(id, status, error) {
    const { error: writeError } = await messages().update({ status, error }).eq('id', id).in('status', ['validated', 'sending'])
    if (writeError) throw new Error(`message non rendu : ${writeError.message}`)
  },
  async failStale(before) {
    const { data, error } = await messages()
      .update({ status: 'failed', error: 'envoi interrompu : vérifier dans Brevo s’il est parti' })
      .eq('status', 'sending')
      .lt('updated_at', before.toISOString())
      .select('id')
    if (error) throw new Error(`envois interrompus illisibles : ${error.message}`)
    return (data ?? []).length
  },
  mailer: (config) => createSmtpMailer(config.smtp, config.from),
  async automatic() {
    await guardSegments()
    return (await autoValidate()).validated
  },
  now: () => new Date(),
}

/** A refusal of the recipient itself (5xx at RCPT TO): the address will never take it. */
function refusesRecipient(error: unknown): boolean {
  const { responseCode, command } = (error ?? {}) as { responseCode?: number; command?: string }
  return typeof responseCode === 'number' && responseCode >= 500 && /RCPT/i.test(command ?? '')
}

type Readiness =
  | { ready: false; reason: Exclude<SendOff, 'paused'>; detail?: string }
  | { ready: true; config: Extract<EmailConfigResult, { ok: true }>['config'] }

/** What must be there before anything leaves, the pause apart: the console reads the same. */
async function readiness(deps: Pick<SendDeps, 'settings' | 'emailConfig' | 'webhookSecret'>): Promise<Readiness> {
  if (!(await deps.settings()).enabled) return { ready: false, reason: 'disabled' }
  const config = await deps.emailConfig()
  if (!config.ok) return { ready: false, reason: 'no_smtp', detail: config.reason }
  if (!(await deps.webhookSecret())) return { ready: false, reason: 'no_webhook' }
  return { ready: true, config: config.config }
}

export async function sendProspectEmails(deps: SendDeps = defaultSendDeps): Promise<SendOutcome> {
  const ready = await readiness(deps)
  if (!ready.ready) return { status: 'off', reason: ready.reason, ...(ready.detail ? { detail: ready.detail } : {}) }

  const now = deps.now()
  const stale = await deps.failStale(new Date(now.getTime() - STALE_SENDING_MS))
  if (stale > 0) console.warn(`[leads] ${stale} envoi(s) interrompu(s), marqué(s) en échec : à vérifier dans Brevo`)
  if (await deps.pause()) return { status: 'off', reason: 'paused' }
  const autoValidated = await deps.automatic()

  const today = parisDay(now)
  const day = await deps.figures(parisMidnight(today))
  const cap = dailyCap(day.firstSentAt ? parisDay(new Date(day.firstSentAt)) : null, today)
  const allowance = passAllowance(cap, day.sent, now)
  let sent = 0
  let excluded = 0
  let failed = 0
  if (allowance === 0) return { status: 'done', sent, excluded, failed, cap, sentToday: day.sent, autoValidated }

  // A few more than the allowance: some may be excluded right before leaving.
  const candidates = await deps.toSend(today, allowance * 3)
  if (candidates.length === 0) return { status: 'done', sent, excluded, failed, cap, sentToday: day.sent, autoValidated }
  const hosts = await deps.clientHosts()
  const mailer = deps.mailer(ready.config)

  for (const message of candidates) {
    if (sent >= allowance) break
    // R1, right before sending: a company that became a client, an address or a company that said no.
    if (hosts.has(siteHost(message.domain))) {
      await deps.release(message.id, 'expired', 'entreprise devenue cliente')
      excluded += 1
      continue
    }
    if (await deps.isSuppressed({ email: message.email, siren: message.siren })) {
      await deps.release(message.id, 'expired', 'sur la liste d’opposition')
      excluded += 1
      continue
    }

    const attempt = await deps.claim(message.id)
    if (attempt === null) continue
    try {
      await mailer.send({ to: message.email, subject: message.subject, html: message.html, text: message.text, headers: message.headers })
    } catch (error) {
      const reason = withoutAddresses(error instanceof Error ? error.message : String(error))
      if (refusesRecipient(error) || attempt >= MAX_ATTEMPTS) {
        await deps.release(message.id, 'failed', reason)
        failed += 1
        console.warn(`[leads] message ${message.id} abandonné : ${reason}`)
        continue
      }
      // The SMTP itself is the trouble (down, quota, refused login): the rest of the pass would fail too.
      await deps.release(message.id, 'validated', reason)
      return { status: 'stopped', sent, excluded, failed, message: reason, autoValidated }
    }
    await deps.markSent(message.id, deps.now())
    sent += 1
  }
  return { status: 'done', sent, excluded, failed, cap, sentToday: day.sent + sent, autoValidated }
}

// ─── What the console shows ──────────────────────────────────────────────────

export interface SendingState {
  /** Why nothing leaves; null when the sending runs. */
  off: { reason: SendOff; detail?: string } | null
  pause: SendingPause | null
  cap: number
  sentToday: number
  /** The last thirty days: the rates of R10 are read there. */
  window: SendingWindow
}

export async function readSendingState(
  deps: Pick<SendDeps, 'settings' | 'emailConfig' | 'webhookSecret' | 'pause' | 'figures' | 'now'> = defaultSendDeps,
): Promise<SendingState> {
  const today = parisDay(deps.now())
  const [ready, pause, day, window] = await Promise.all([
    readiness(deps),
    deps.pause(),
    deps.figures(parisMidnight(today)),
    deps.figures(rateWindowStart(today)),
  ])
  const off: SendingState['off'] = !ready.ready
    ? { reason: ready.reason, ...(ready.detail ? { detail: ready.detail } : {}) }
    : pause
      ? { reason: 'paused' }
      : null
  return {
    off,
    pause,
    cap: dailyCap(day.firstSentAt ? parisDay(new Date(day.firstSentAt)) : null, today),
    sentToday: day.sent,
    window,
  }
}
