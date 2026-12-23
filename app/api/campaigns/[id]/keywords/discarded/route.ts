import { NextResponse } from 'next/server'
import { z } from 'zod'
import { DISCARDED_PAGE_SIZE, listDiscardedKeywords } from '@/lib/keywords/campaign-store'
import { DISCARD_LABELS, type DiscardReason } from '@/src/core/domain/keywords/selection'

/**
 * GET /api/campaigns/<id>/keywords/discarded?reason=volume&offset=0
 *
 * What the research set aside for one reason, a page at a time. An unknown
 * campaign has none: the list is empty, there is nothing to tell apart.
 */
const Query = z.object({
  id: z.guid(),
  reason: z.enum(Object.keys(DISCARD_LABELS) as [DiscardReason, ...DiscardReason[]]),
  offset: z.coerce.number().int().min(0).max(5000),
})

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const { searchParams } = new URL(req.url)
  const query = Query.safeParse({
    id: (await context.params).id,
    reason: searchParams.get('reason'),
    offset: searchParams.get('offset') ?? 0,
  })
  if (!query.success) return NextResponse.json({ error: 'Demande invalide.' }, { status: 400 })
  try {
    const keywords = await listDiscardedKeywords(query.data.id, query.data.reason, query.data.offset)
    return NextResponse.json({ keywords, more: keywords.length === DISCARDED_PAGE_SIZE })
  } catch (error) {
    console.error('[mots-cles] mots-clés écartés :', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'La liste n’a pas pu être lue. Réessayez dans un instant.' }, { status: 500 })
  }
}
