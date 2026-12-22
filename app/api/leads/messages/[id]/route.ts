import { NextResponse } from 'next/server'
import { z } from 'zod'
import { readJson } from '@/lib/client-space/schemas'
import { SENDING_TEXT } from '@/lib/leads/labels'
import { discardMessage, markOutcome, validateMessage, type GestureOutcome } from '@/lib/leads/messages'
import { CORRECTION_CHARS } from '@/src/core/domain/leads/sending'

/**
 * POST /api/leads/messages/<message> — the operator's gesture on an e-mail of
 * the queue (MAIL-4, MAIL-8, SUIV-4): validate it (with the corrections, if
 * any), set it aside, or say the prospect answered, became a client or said no.
 *
 * Behind the operator gate (proxy.ts). The writes are conditional: a message
 * that moved meanwhile answers 409, and the console reloads.
 *
 *   200 { status }        written
 *   400                   not a gesture, or a correction too long
 *   404                   no such message
 *   409 { error }         the message moved meanwhile
 *   422 { error }         it cannot be rendered (no audit, no address left)
 */
const correction = (max: number) =>
  z
    .string()
    .max(max)
    .nullish()
    .transform((value) => value?.replace(/\s+/g, ' ').trim() || null)

const GestureBody = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('validate'),
    companyLabel: correction(CORRECTION_CHARS.company),
    subjectLabel: correction(CORRECTION_CHARS.subject),
  }),
  z.object({ action: z.literal('discard') }),
  z.object({ action: z.enum(['replied', 'client', 'declined']) }),
])

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const parsed = GestureBody.safeParse(await readJson(req))
  if (!parsed.success || !z.guid().safeParse(id).success) {
    return NextResponse.json({ error: SENDING_TEXT.failed }, { status: 400 })
  }

  try {
    const body = parsed.data
    const outcome: GestureOutcome =
      body.action === 'validate'
        ? await validateMessage(id, { companyLabel: body.companyLabel, subjectLabel: body.subjectLabel })
        : body.action === 'discard'
          ? await discardMessage(id)
          : await markOutcome(id, body.action)
    switch (outcome.kind) {
      case 'done':
        return NextResponse.json({ status: outcome.status })
      case 'not_found':
        return NextResponse.json({ error: 'Introuvable.' }, { status: 404 })
      case 'changed':
        return NextResponse.json({ error: SENDING_TEXT.changed }, { status: 409 })
      case 'problem':
        return NextResponse.json({ error: SENDING_TEXT.cannotRender(outcome.message) }, { status: 422 })
    }
  } catch (error) {
    // R14: the database's words, never the prospect's address.
    console.error('[leads] geste sur un message :', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: SENDING_TEXT.failed }, { status: 500 })
  }
}
