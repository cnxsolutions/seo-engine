import { NextResponse } from 'next/server'
import { z } from 'zod'
import { retryFailedSlot, type RetrySlotOutcome } from '@/lib/scheduler/editorial'

const REFUSALS: Record<Exclude<RetrySlotOutcome, 'retried'>, { status: number; error: string }> = {
  not_found: { status: 404, error: 'Créneau introuvable.' },
  not_failed: { status: 409, error: 'Ce créneau n’est plus en échec : rechargez le calendrier.' },
  not_a_page: { status: 409, error: 'Un post de fiche Google se relance depuis la publication, pas depuis le calendrier.' },
  published: { status: 409, error: 'La page de ce créneau est déjà en ligne : la relancer publierait un doublon.' },
}

/** « Relancer » : a failed page slot goes back to the planner with a fresh budget of attempts. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.guid().safeParse(id).success) return NextResponse.json({ error: REFUSALS.not_found.error }, { status: 404 })

  try {
    const outcome = await retryFailedSlot(id)
    if (outcome === 'retried') return NextResponse.json({ success: true })
    const refusal = REFUSALS[outcome]
    return NextResponse.json({ error: refusal.error }, { status: refusal.status })
  } catch (error) {
    console.error('[calendar] relance impossible :', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Relance impossible pour le moment.' }, { status: 500 })
  }
}
