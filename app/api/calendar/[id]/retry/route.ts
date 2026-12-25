import { NextResponse } from 'next/server'
import { z } from 'zod'
import { retryFailedSlot, type RetrySlotOutcome } from '@/lib/scheduler/editorial'

const REFUSALS: Record<Exclude<RetrySlotOutcome, 'retried'>, { status: number; error: string }> = {
  not_found: { status: 404, error: 'Page introuvable : rechargez la liste.' },
  not_failed: { status: 409, error: 'Cette page n’attend plus d’être écrite à nouveau : rechargez la liste.' },
  not_a_page: { status: 409, error: 'Un post de la fiche Google ne se relance pas ici.' },
  published: { status: 409, error: 'Cette page est déjà en ligne : l’écrire à nouveau publierait un doublon.' },
}

/** « Écrire à nouveau »: a failed page slot goes back to the planner with a fresh budget of attempts. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.guid().safeParse(id).success) return NextResponse.json({ error: REFUSALS.not_found.error }, { status: 404 })

  try {
    const outcome = await retryFailedSlot(id)
    if (outcome === 'retried') return NextResponse.json({ success: true })
    const refusal = REFUSALS[outcome]
    return NextResponse.json({ error: refusal.error }, { status: refusal.status })
  } catch (error) {
    console.error('[pages] nouvelle rédaction impossible :', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'L’opération n’a pas abouti. Réessayez dans un instant.' }, { status: 500 })
  }
}
