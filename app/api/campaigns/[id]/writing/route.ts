import { NextResponse } from 'next/server'
import { z } from 'zod'
import { launchWriting, pauseCampaign, resumeCampaign } from '@/lib/scheduler/campaign-writing'

/**
 * /api/campaigns/<id>/writing — « Lancer l'écriture », « Mettre en pause » and
 * « Reprendre » (U3). The only way a campaign starts, stops or starts again.
 *
 *   POST    plans the pages of the chosen subjects, from tomorrow on, in place
 *           of the pages still planned; a paused campaign resumes with them.
 *           { pages }
 *   PATCH   { active }   pauses, or resumes without anything of the old plan.
 *           { active, pages }
 *
 *   404 { error }   no such campaign
 *   409 { error }   already being done
 *   422 { error }   nothing to write, or no day to write on: the reason in words
 *
 * Writing the plan asks the model: up to a minute. Behind the tool's access
 * barrier (proxy.ts), like every /api route.
 */

type Context = { params: Promise<{ id: string }> }

const Activity = z.strictObject({ active: z.boolean() })

const REFUSALS = {
  not_found: { status: 404, error: 'Campagne introuvable.' },
  busy: { status: 409, error: 'C’est déjà en cours pour cette campagne : attendez une minute, puis rechargez la page.' },
  no_subject: { status: 422, error: 'Aucune page à écrire : rien n’est choisi, ou votre site a déjà une page pour chaque recherche choisie.' },
  no_day: { status: 422, error: 'Le rythme de cette campagne ne laisse aucun jour d’écriture. Changez-le dans « Modifier la campagne ».' },
} as const

const refuse = (kind: keyof typeof REFUSALS) => {
  const { status, error } = REFUSALS[kind]
  return NextResponse.json({ error }, { status })
}

/** The detail goes to the server's log; the screen gets a sentence. Nothing was changed, or the next try sets it right. */
function serverError(what: string, error: unknown) {
  console.error(`[ecriture] ${what} :`, error instanceof Error ? error.message : error)
  return NextResponse.json({ error: 'L’opération n’a pas abouti. Réessayez dans un instant.' }, { status: 500 })
}

export async function POST(_req: Request, { params }: Context) {
  const { id } = await params
  if (!z.guid().safeParse(id).success) return refuse('not_found')
  try {
    const outcome = await launchWriting(id)
    return outcome.kind === 'launched' ? NextResponse.json({ pages: outcome.pages }) : refuse(outcome.kind)
  } catch (error) {
    return serverError(`lancement de la campagne ${id}`, error)
  }
}

export async function PATCH(req: Request, { params }: Context) {
  const { id } = await params
  if (!z.guid().safeParse(id).success) return refuse('not_found')
  const wanted = Activity.safeParse(await req.json().catch(() => null))
  if (!wanted.success) return NextResponse.json({ error: 'Demande invalide.' }, { status: 400 })
  try {
    if (!wanted.data.active) {
      return (await pauseCampaign(id)) ? NextResponse.json({ active: false, pages: 0 }) : refuse('not_found')
    }
    const outcome = await resumeCampaign(id)
    return outcome.kind === 'resumed' ? NextResponse.json({ active: true, pages: outcome.pages }) : refuse(outcome.kind)
  } catch (error) {
    return serverError(`${wanted.data.active ? 'reprise' : 'pause'} de la campagne ${id}`, error)
  }
}
