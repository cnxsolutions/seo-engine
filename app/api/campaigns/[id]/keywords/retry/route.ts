import { NextResponse } from 'next/server'
import { z } from 'zod'
import { retryFailedSearches } from '@/lib/keywords/campaign-store'

/**
 * POST /api/campaigns/<id>/keywords/retry — asks Google Ads again for the
 * searches of the research under way that it never answered (UX-R4). They take
 * their place in the queue back; nothing is opened at once.
 *
 *   200 { retried }   how many went back in the queue
 *   404 { error }     not an id
 *   409 { error }     nothing to ask again: another click did it, or the
 *                     research is over
 *
 * Behind the tool's access barrier (proxy.ts), like every /api route.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.guid().safeParse(id).success) return NextResponse.json({ error: 'Campagne introuvable.' }, { status: 404 })
  try {
    const retried = await retryFailedSearches(id)
    if (retried === 0) {
      return NextResponse.json({ error: 'Aucune recherche à relancer : la page n’était plus à jour. Rechargez-la.' }, { status: 409 })
    }
    console.log(`[mots-cles] campagne ${id} : ${retried} recherche(s) sans réponse remise(s) en file`)
    return NextResponse.json({ retried })
  } catch (error) {
    console.error('[mots-cles] relance :', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'La relance n’a pas pu être enregistrée. Réessayez dans un instant.' }, { status: 500 })
  }
}
