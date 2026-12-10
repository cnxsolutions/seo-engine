// ─────────────────────────────────────────────────────────────────────────────
// La fiche de recherche d'UNE génération, lue en base (SERP-7)
// ─────────────────────────────────────────────────────────────────────────────
//
// Deux clés de `page_payload`, extraites par Postgres : la page elle-même (son
// HTML, ses schémas) ne quitte pas la base pour rien.

import { createServiceClient } from '@/lib/supabase'
import type { ResearchResponse } from '@/app/api/generations/[id]/research/types'
import { toResearchResponse } from './research-view'

/** null quand la génération n'existe pas ; une fiche vide quand elle existe sans recherche. */
export async function readGenerationResearch(generationId: string): Promise<ResearchResponse | null> {
  const { data, error } = await createServiceClient()
    .from('generations')
    .select('research:page_payload->searchResearch,coverage:page_payload->coverageCheck')
    .eq('id', generationId)
    .maybeSingle()
    .overrideTypes<{ research: unknown; coverage: unknown }, { merge: false }>()

  if (error) throw new Error(error.message)
  return data ? toResearchResponse(data) : null
}
