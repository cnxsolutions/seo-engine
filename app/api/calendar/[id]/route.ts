import { NextResponse } from 'next/server'
import { z } from 'zod'
import { cancelPlannedPage, movePlannedPage, type PlannedRefusal } from '@/lib/pages/planned'
import { parisTime } from '@/src/core/domain/keywords/queue'

/**
 * /api/calendar/<id> — the day of a planned page (U4).
 *
 *   PATCH   { scheduled_date }   « Changer la date »: today or later, never
 *           back in the past, where it would leave at the next pass.
 *   DELETE  « Annuler cette page »: it leaves the calendar, and its search
 *           joins those the operator refused.
 *
 *   404 { error }   no such page
 *   409 { error }   no longer planned, asked by a client, or a research is
 *                   being sorted: the reason in words
 *
 * Nothing else of a day can be written here: its status belongs to the
 * scheduler, which moves it through compare-and-swap claims, and its search is
 * the subject it was planned on — another page is another subject.
 */

type Context = { params: Promise<{ id: string }> }

const Move = z.strictObject({ scheduled_date: z.iso.date() })

const REFUSALS: Readonly<Record<PlannedRefusal, { status: number; error: string }>> = {
  not_found: { status: 404, error: 'Page introuvable : rechargez la liste.' },
  not_planned: { status: 409, error: 'Cette page n’attend plus sa date : elle s’écrit, ou elle est déjà écrite. Rechargez la liste.' },
  from_client: { status: 409, error: 'Cette page a été demandée par un client : sa demande se règle dans « Demandes ».' },
  busy: { status: 409, error: 'Une recherche de mots-clés est en cours de tri pour cette campagne : réessayez dans quelques minutes.' },
}

const refuse = (kind: PlannedRefusal) => NextResponse.json({ error: REFUSALS[kind].error }, { status: REFUSALS[kind].status })

function serverError(what: string, error: unknown) {
  console.error(`[pages] ${what} :`, error instanceof Error ? error.message : error)
  return NextResponse.json({ error: 'L’opération n’a pas abouti. Réessayez dans un instant.' }, { status: 500 })
}

export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params
  if (!z.guid().safeParse(id).success) return refuse('not_found')
  const wanted = Move.safeParse(await request.json().catch(() => null))
  if (!wanted.success) return NextResponse.json({ error: 'Choisissez une date.' }, { status: 400 })
  const { scheduled_date: day } = wanted.data
  if (day < parisTime(new Date()).day) return NextResponse.json({ error: 'Cette date est passée : choisissez aujourd’hui ou plus tard.' }, { status: 400 })
  try {
    const outcome = await movePlannedPage(id, day)
    return outcome === 'moved' ? NextResponse.json({ day }) : refuse(outcome)
  } catch (error) {
    return serverError(`nouvelle date de la page ${id}`, error)
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  const { id } = await params
  if (!z.guid().safeParse(id).success) return refuse('not_found')
  try {
    const outcome = await cancelPlannedPage(id)
    return outcome === 'cancelled' ? NextResponse.json({ cancelled: true }) : refuse(outcome)
  } catch (error) {
    return serverError(`annulation de la page ${id}`, error)
  }
}
