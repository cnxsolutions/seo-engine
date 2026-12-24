import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getCampaignByIdSafe } from '@/lib/db'
import { readCampaignResults } from '@/lib/keywords/results'

/**
 * GET /api/campaigns/<id>/keywords/results
 *
 * What the published subjects brought (M6): each page's first three months in
 * Search Console, and what to do about it. Read when the « Publiés » tab opens.
 */
const NOT_FOUND = { error: 'Campagne introuvable.' }

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  if (!z.guid().safeParse(id).success) return NextResponse.json(NOT_FOUND, { status: 404 })
  try {
    const campaign = await getCampaignByIdSafe(id)
    if (!campaign?.site_id) return NextResponse.json(NOT_FOUND, { status: 404 })
    return NextResponse.json(await readCampaignResults({ id, site_id: campaign.site_id, site: campaign.site }, new Date()))
  } catch (error) {
    console.error('[mots-cles] résultats des sujets :', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Les mesures n’ont pas pu être lues. Réessayez dans un instant.' }, { status: 500 })
  }
}
