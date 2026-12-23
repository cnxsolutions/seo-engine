import { NextResponse } from 'next/server'
import { z } from 'zod'
import { readJson } from '@/lib/client-space/schemas'
import { campaignExists, countPendingRuns, listKeywordRuns, supabaseKeywordResearchStore } from '@/lib/keywords/store'
import { MAX_PENDING_RUNS, MAX_PLANNER_SEED_LENGTH, MAX_PLANNER_SEEDS, seedBatches } from '@/src/core/domain/keywords/planner'

/**
 * /api/keyword-research — the Keyword Planner searches (M3, ADS-1 to ADS-5).
 *
 *   POST { campaignId?, seeds }  queues one search; the scheduler hands it to
 *                                the indexer's Chrome at its next pass (three a
 *                                day, R9), never at once.
 *   GET                          the latest searches, newest first.
 *
 * Behind the tool's access barrier (proxy.ts), like every /api route.
 *
 *   201 { run }     queued
 *   400 { error }   not 1 to 10 keywords of 80 characters at most
 *   404 { error }   no such campaign
 *   429 { error }   MAX_PENDING_RUNS already waiting
 */
const Seed = z
  .string()
  .max(MAX_PLANNER_SEED_LENGTH)
  // Typed by a person in a search box: no tab, no line break, no control character.
  .refine((seed) => !/[\u0000-\u001f\u007f]/.test(seed))

const ResearchBody = z.object({
  campaignId: z.guid().nullish(),
  seeds: z.array(Seed).min(1).max(MAX_PLANNER_SEEDS * 2),
})

const INVALID = `De 1 à ${MAX_PLANNER_SEEDS} mots-clés différents, de ${MAX_PLANNER_SEED_LENGTH} caractères au plus.`

export async function POST(req: Request) {
  const parsed = ResearchBody.safeParse(await readJson(req))
  // Duplicates and blanks aside, the list must fit in one search of the tool.
  const batches = parsed.success ? seedBatches(parsed.data.seeds) : []
  if (!parsed.success || batches.length !== 1) {
    return NextResponse.json({ error: INVALID }, { status: 400 })
  }

  try {
    const campaignId = parsed.data.campaignId ?? null
    if (campaignId && !(await campaignExists(campaignId))) {
      return NextResponse.json({ error: 'Campagne introuvable.' }, { status: 404 })
    }
    if ((await countPendingRuns()) >= MAX_PENDING_RUNS) {
      return NextResponse.json(
        { error: `${MAX_PENDING_RUNS} recherches attendent déjà leur tour : réessayez quand la file aura avancé.` },
        { status: 429 }
      )
    }
    const run = await supabaseKeywordResearchStore.enqueue({ campaignId, seeds: batches[0] })
    console.log(`[mots-cles] recherche ${run.id} mise en file (${run.seeds.length} mots-clés)`)
    return NextResponse.json({ run }, { status: 201 })
  } catch (error) {
    console.error('[mots-cles] mise en file refusée', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'La recherche n’a pas pu être enregistrée. Réessayez dans un instant.' }, { status: 500 })
  }
}

export async function GET() {
  try {
    return NextResponse.json({ runs: await listKeywordRuns(30) })
  } catch (error) {
    console.error('[mots-cles] file illisible', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Les recherches n’ont pas pu être lues. Réessayez dans un instant.' }, { status: 500 })
  }
}
