import { NextResponse } from 'next/server'
import { timingSafeEqual } from '@/lib/crypto'
import { readBrevoEvents, recordBrevoEvents, webhookCredential } from '@/lib/leads/brevo-events'
import { leadsWebhookSecret } from '@/lib/settings/values'

/**
 * POST /api/leads/brevo — Brevo reports a bounce, a complaint or an
 * unsubscribe (MAIL-6, lib/leads/brevo-events.ts).
 *
 * Outside the operator's gate, on the prospecting name only (proxy.ts, counted
 * per IP). It asks for its own secret, typed in Paramètres > Envoi de la
 * prospection and given to Brevo as the webhook's password (Basic) or token
 * (Bearer). Without a secret saved, it refuses everything: the sending refuses
 * to start in that case too.
 *
 *   200 { recorded, ignored }   read; an event about another e-mail is ignored
 *   400                         not JSON
 *   401                         no secret, or the wrong one
 *   413                         a body no Brevo event weighs
 *   500                         not recorded: Brevo posts it again
 *   503                         no secret saved
 */
const MAX_BODY_CHARS = 256 * 1024

export async function POST(request: Request) {
  const secret = await leadsWebhookSecret()
  if (!secret) return NextResponse.json({ error: 'Webhook non configure' }, { status: 503 })

  const presented = webhookCredential(request.headers.get('authorization'))
  if (!presented || !(await timingSafeEqual(presented, secret))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_CHARS) return NextResponse.json({ error: 'Trop long' }, { status: 413 })
  const raw = await request.text()
  if (raw.length > MAX_BODY_CHARS) return NextResponse.json({ error: 'Trop long' }, { status: 413 })

  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'JSON attendu' }, { status: 400 })
  }

  try {
    const { recorded, ignored, paused } = await recordBrevoEvents(readBrevoEvents(body))
    return NextResponse.json({ recorded, ignored, paused })
  } catch (error) {
    // R14: the error is the database's; the event, with its address, is not logged.
    console.error('[leads] retour de Brevo non enregistré :', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Non enregistre' }, { status: 500 })
  }
}
