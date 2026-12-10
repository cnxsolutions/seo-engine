import { NextResponse } from 'next/server'
import { z } from 'zod'
import { readGenerationResearch } from '@/lib/serp/generation-research'

/**
 * La fiche de recherche d'une page et sa couverture (SERP-7), lues quand
 * l'opérateur déplie « Ce que les gens cherchent » sur une ligne de la
 * publication. Derrière la barrière de l'opérateur (proxy.ts), comme tout /api
 * hors de l'espace client.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.guid().safeParse(id).success) return NextResponse.json({ error: 'Rédaction introuvable.' }, { status: 404 })

  try {
    const research = await readGenerationResearch(id)
    if (!research) return NextResponse.json({ error: 'Rédaction introuvable.' }, { status: 404 })
    return NextResponse.json(research)
  } catch (error) {
    console.error('[research] lecture de la fiche impossible :', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Lecture de la fiche impossible pour le moment.' }, { status: 500 })
  }
}
