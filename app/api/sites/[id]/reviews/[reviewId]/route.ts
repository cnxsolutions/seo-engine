import { NextResponse } from 'next/server'
import { z } from 'zod'
import { setReviewAside } from '@/lib/gbp/profile-store'

/**
 * PATCH /api/sites/<id>/reviews/<reviewId> { aside } — « Ne pas répondre » (F4).
 *
 * Nothing changes on Google: the review stops being waited for, on the profile's
 * screen and on the home page. `false` puts it back.
 *
 *   404 { error }   no such review on the profile of this site
 */
type Context = { params: Promise<{ id: string; reviewId: string }> }

const Choice = z.strictObject({ aside: z.boolean() })

const refuse = (status: number, error: string) => NextResponse.json({ error }, { status })
const isId = (value: string) => z.guid().safeParse(value).success

export async function PATCH(req: Request, { params }: Context) {
  const { id, reviewId } = await params
  if (!isId(id) || !isId(reviewId)) return refuse(404, 'Avis introuvable.')
  const choice = Choice.safeParse(await req.json().catch(() => null))
  if (!choice.success) return refuse(400, 'Demande invalide.')
  try {
    return (await setReviewAside(id, reviewId, choice.data.aside ? new Date() : null)) ? NextResponse.json({ ok: true }) : refuse(404, 'Avis introuvable.')
  } catch (error) {
    console.error(`[fiches] avis ${reviewId} :`, error instanceof Error ? error.message : error)
    return refuse(500, 'L’opération n’a pas abouti. Réessayez dans un instant.')
  }
}
