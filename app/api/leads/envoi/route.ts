import { NextResponse } from 'next/server'
import { z } from 'zod'
import { readJson } from '@/lib/client-space/schemas'
import { SENDING_TEXT } from '@/lib/leads/labels'
import { pauseSending, resumeSending } from '@/lib/leads/messages'

/**
 * POST /api/leads/envoi — the manual switch of the sending (MAIL-6): pause it,
 * or resume it after a pause, manual or automatic. Behind the operator gate.
 * Pausing twice keeps the first pause; resuming without one changes nothing.
 *
 *   200 { paused }   written
 *   400              not a gesture
 */
const SwitchBody = z.object({ action: z.enum(['pause', 'resume']) })

export async function POST(req: Request) {
  const parsed = SwitchBody.safeParse(await readJson(req))
  if (!parsed.success) return NextResponse.json({ error: SENDING_TEXT.failed }, { status: 400 })

  try {
    if (parsed.data.action === 'pause') await pauseSending('manual')
    else await resumeSending()
    console.info(`[leads] envoi ${parsed.data.action === 'pause' ? 'mis en pause' : 'repris'} par l'opérateur`)
    return NextResponse.json({ paused: parsed.data.action === 'pause' })
  } catch (error) {
    console.error('[leads] interrupteur de l envoi :', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: SENDING_TEXT.failed }, { status: 500 })
  }
}
