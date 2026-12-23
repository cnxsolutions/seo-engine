import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getCampaignByIdSafe } from '@/lib/db'
import { startCampaignResearch } from '@/lib/keywords/campaign-research'
import { BuildInProgressError, decideSubjects, mergeSubjects, readKeywordBoard } from '@/lib/keywords/campaign-store'
import { MAX_MERGED_SUBJECTS } from '@/lib/keywords/labels'
import { readValidatedOffer } from '@/lib/offer/repository'
import { MAX_PENDING_RUNS } from '@/src/core/domain/keywords/planner'

/**
 * /api/campaigns/<id>/keywords — the keyword research of a campaign (M4).
 *
 *   GET     { research, built, searches, subjects, keywords, offerValidated }
 *   POST    asks for a research. Its searches wait for the passes of the day
 *           (R9); a research whose seeds are all answered already is built
 *           within five minutes.
 *   PATCH   { decision, subjectIds }      validates, discards, or puts back
 *           { target, sources }           merges subjects into one
 *
 * Behind the tool's access barrier (proxy.ts), like every /api route. The
 * database holds the rules of a decision (keyword_decide_subjects,
 * keyword_merge_subjects, migration 044): a subject at the plan, published or
 * covered is not touched, and the answer says which ones changed. While a
 * research is being turned into subjects, both are refused (409).
 */

type Context = { params: Promise<{ id: string }> }

/** One screenful of subjects: a research studies 300 searches at most. */
const MAX_SUBJECTS_PER_CALL = 300

const Id = z.guid()
const Action = z.union([
  z.strictObject({
    decision: z.enum(['validated', 'discarded', 'proposed']),
    subjectIds: z.array(z.guid()).min(1).max(MAX_SUBJECTS_PER_CALL),
  }),
  z.strictObject({ target: z.guid(), sources: z.array(z.guid()).min(1).max(MAX_MERGED_SUBJECTS - 1) }),
])

const NOT_FOUND = { error: 'Campagne introuvable.' }

const REFUSALS = {
  not_found: { status: 404, error: NOT_FOUND.error },
  no_offer: { status: 409, error: 'Validez d’abord la fiche offre : c’est elle qui dit quels mots-clés concernent l’entreprise.' },
  already_running: { status: 409, error: 'Une recherche est déjà en cours pour cette campagne.' },
  no_seed: { status: 409, error: 'Aucun mot de départ : ajoutez des mots-clés à la campagne ou des services à la fiche offre.' },
  queue_full: { status: 429, error: `La file est pleine (${MAX_PENDING_RUNS} recherches attendent) : réessayez demain.` },
} as const

/** The detail goes to the server's log; the screen gets a sentence, nothing of the database. */
function serverError(what: string, error: unknown) {
  console.error(`[mots-cles] ${what} :`, error instanceof Error ? error.message : error)
  return NextResponse.json({ error: 'Les mots-clés n’ont pas pu être lus ou enregistrés. Réessayez dans un instant.' }, { status: 500 })
}

export async function GET(_req: Request, context: Context) {
  const { id } = await context.params
  if (!Id.safeParse(id).success) return NextResponse.json(NOT_FOUND, { status: 404 })
  try {
    if (!(await getCampaignByIdSafe(id))) return NextResponse.json(NOT_FOUND, { status: 404 })
    const [board, offer] = await Promise.all([readKeywordBoard(id), readValidatedOffer(id)])
    return NextResponse.json({ ...board, offerValidated: offer !== null })
  } catch (error) {
    return serverError('lecture', error)
  }
}

export async function POST(_req: Request, context: Context) {
  const { id } = await context.params
  if (!Id.safeParse(id).success) return NextResponse.json(NOT_FOUND, { status: 404 })
  try {
    const outcome = await startCampaignResearch(id)
    if (outcome.kind !== 'started') {
      const { status, error } = REFUSALS[outcome.kind]
      return NextResponse.json({ error }, { status })
    }
    const { newSearches, reusedSearches } = outcome
    return NextResponse.json({ newSearches, reusedSearches }, { status: 201 })
  } catch (error) {
    return serverError('lancement', error)
  }
}

export async function PATCH(req: Request, context: Context) {
  const { id } = await context.params
  if (!Id.safeParse(id).success) return NextResponse.json(NOT_FOUND, { status: 404 })
  const action = Action.safeParse(await req.json().catch(() => null))
  if (!action.success) return NextResponse.json({ error: 'Demande invalide.' }, { status: 400 })
  try {
    if ('decision' in action.data) {
      return NextResponse.json({ changed: await decideSubjects(id, action.data.subjectIds, action.data.decision) })
    }
    return NextResponse.json({ merged: await mergeSubjects(id, action.data.target, action.data.sources) })
  } catch (error) {
    if (error instanceof BuildInProgressError) {
      return NextResponse.json({ error: 'Le classement des mots-clés est en cours : réessayez dans une minute.' }, { status: 409 })
    }
    return serverError('décision', error)
  }
}
