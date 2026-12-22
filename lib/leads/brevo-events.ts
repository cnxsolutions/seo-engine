// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what Brevo reports about the e-mails it carried
// docs/cadrage-leads.md MAIL-6, R1, R10, R11, R14 (P5)
// ─────────────────────────────────────────────────────────────────────────────
//
// Brevo's transactional webhook posts one event per message: a hard bounce, a
// spam report, an unsubscribe through its own link. Each prospecting e-mail
// carries `X-Mailin-custom: cnx-lead:<id>` (lib/leads/messages.ts), echoed in
// the event; an event without it — the clients' e-mails may go through the same
// Brevo account — is none of this module's business.
//
// A bounce marks the message and puts the address's fingerprint on the
// opposition list (it will never take an e-mail). A complaint, or Brevo's
// unsubscribe, is an opposition: the same as the prospect's own click (R11).
// Then the rates of the last thirty days are read again, and the sending
// pauses itself as soon as one passes its threshold (R10).

import { automaticPause, brevoOutcome, rateWindowStart, type PauseReason, type SendingFigures } from '@/src/core/domain/leads/sending'
import { parisDay } from '@/src/core/domain/leads/collection-days'
import type { SuppressionReason } from '@/src/core/domain/leads/suppression'
import { createServiceClient } from '@/lib/supabase'
import { BREVO_MESSAGE_PREFIX, pauseSending, sendingFigures, type MessageOutcome } from './messages'
import { oppose, type OpposingProspect } from './opposition'
import { suppress } from './suppressions'
import { guardSegments } from './tracking'

export interface BrevoEvent {
  event: string
  messageId: string
}

const MESSAGE_ID = new RegExp(`${BREVO_MESSAGE_PREFIX}([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})`, 'i')

/** The events of a body, one or a list; those not about a prospecting e-mail are left out. */
export function readBrevoEvents(body: unknown): BrevoEvent[] {
  const items = Array.isArray(body) ? body : [body]
  const events: BrevoEvent[] = []
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const custom = record['X-Mailin-custom'] ?? record['x-mailin-custom']
    const match = typeof custom === 'string' ? MESSAGE_ID.exec(custom) : null
    if (match && typeof record.event === 'string') events.push({ event: record.event, messageId: match[1].toLowerCase() })
  }
  return events
}

/**
 * The secret Brevo presents: the password of a Basic header (whatever the
 * user name), or a Bearer token. Null for anything else.
 */
export function webhookCredential(header: string | null): string | null {
  const [scheme, value] = (header ?? '').trim().split(/\s+/, 2)
  if (!value) return null
  if (/^bearer$/i.test(scheme)) return value
  if (!/^basic$/i.test(scheme)) return null
  try {
    const decoded = Buffer.from(value, 'base64').toString('utf8')
    const colon = decoded.indexOf(':')
    return colon >= 0 && colon < decoded.length - 1 ? decoded.slice(colon + 1) : null
  } catch {
    return null
  }
}

/** What Brevo reports on a message; the operator records the other outcomes. */
type ReportedOutcome = 'bounced' | 'complained'

export interface ReportedMessage {
  status: string
  outcome: MessageOutcome | null
  prospect: OpposingProspect
}

export interface EventDeps {
  message(id: string): Promise<ReportedMessage | null>
  setOutcome(id: string, outcome: ReportedOutcome, at: Date): Promise<void>
  oppose(prospect: OpposingProspect, reason: SuppressionReason): Promise<void>
  suppressAddress(email: string): Promise<void>
  figures(since: string): Promise<SendingFigures>
  pause(reason: PauseReason, figures: SendingFigures): Promise<void>
  /** SUIV-3: the automatic segments that must go back to the operator; how many did. */
  guardSegments(): Promise<number>
  now(): Date
}

export interface EventsOutcome {
  recorded: number
  ignored: number
  paused: PauseReason | null
  /** Automatic segments sent back to the operator by these events. */
  segmentsStopped: number
}

/** The real ones: the database, the opposition list. Exported for the integration test. */
export const defaultEventDeps: EventDeps = {
  async message(id) {
    const { data, error } = await createServiceClient()
      .from('lead_messages')
      .select('status, outcome, leads!inner(id, siren, email)')
      .eq('id', id)
      .maybeSingle()
    if (error) throw new Error(`message illisible : ${error.message}`)
    const row = data as { status: string; outcome: MessageOutcome | null; leads: OpposingProspect } | null
    return row ? { status: row.status, outcome: row.outcome, prospect: row.leads } : null
  },
  async setOutcome(id, outcome, at) {
    const { error } = await createServiceClient()
      .from('lead_messages')
      .update({ outcome, outcome_at: at.toISOString() })
      .eq('id', id)
      .eq('status', 'sent')
    if (error) throw new Error(`retour non enregistré : ${error.message}`)
  },
  oppose,
  suppressAddress: (email) => suppress('email', email, 'rebond'),
  figures: sendingFigures,
  pause: pauseSending,
  guardSegments: async () => (await guardSegments()).length,
  now: () => new Date(),
}

/** A complaint outweighs whatever was recorded before; a bounce overwrites nothing (an answer, a client, a refusal). */
function overrides(next: ReportedOutcome, current: MessageOutcome | null): boolean {
  return current === null || (next === 'complained' && current !== 'complained')
}

export async function recordBrevoEvents(events: readonly BrevoEvent[], deps: EventDeps = defaultEventDeps): Promise<EventsOutcome> {
  let recorded = 0
  let ignored = 0
  let rated = false
  for (const { event, messageId } of events) {
    const outcome = brevoOutcome(event)
    const message = outcome ? await deps.message(messageId) : null
    if (!outcome || !message) {
      ignored += 1
      continue
    }
    if (outcome === 'opposed') {
      if (message.prospect.email) await deps.oppose(message.prospect, 'opposition')
    } else {
      if (message.status === 'sent' && overrides(outcome, message.outcome)) {
        await deps.setOutcome(messageId, outcome, deps.now())
        rated = true
      }
      if (outcome === 'complained' && message.prospect.email) await deps.oppose(message.prospect, 'plainte')
      if (outcome === 'bounced' && message.prospect.email) await deps.suppressAddress(message.prospect.email)
    }
    // R14: the message, never the address.
    console.info(`[leads] retour de Brevo : ${event} (message ${messageId})`)
    recorded += 1
  }

  let paused: PauseReason | null = null
  let segmentsStopped = 0
  if (rated) {
    segmentsStopped = await deps.guardSegments()
    const figures = await deps.figures(rateWindowStart(parisDay(deps.now())))
    paused = automaticPause(figures)
    if (paused) {
      await deps.pause(paused, { sent: figures.sent, bounced: figures.bounced, complained: figures.complained })
      console.warn(`[leads] envoi en pause : ${paused === 'complaints' ? 'plaintes' : 'rebonds'} au-delà du seuil`, figures)
    }
  }
  return { recorded, ignored, paused, segmentsStopped }
}
