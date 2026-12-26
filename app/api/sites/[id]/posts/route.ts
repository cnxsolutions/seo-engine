import { NextResponse } from 'next/server'
import { AiOutputError } from '@/lib/ai/openai'
import { writePost } from '@/lib/gbp/posting'
import { WRITING_REFUSALS } from '@/lib/gbp/posts-state'
import { NO_PROFILE, postingProfileOf, refuse, serverError } from './shared'

/**
 * POST /api/sites/<id>/posts — « Écrire un post » (F3). Half a minute.
 *
 *   404 { error }   no profile linked to this site
 *   409 { error }   one is already waiting
 *   422 { error }   nothing to say, or nothing fit to be shown
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const profile = await postingProfileOf(id)
    if (!profile) return refuse(404, NO_PROFILE)
    const outcome = await writePost(profile)
    return outcome === 'written' ? NextResponse.json({ ok: true }) : refuse(outcome === 'waiting' ? 409 : 422, WRITING_REFUSALS[outcome])
  } catch (error) {
    if (error instanceof AiOutputError) return refuse(502, 'La réponse reçue n’est pas utilisable. Réessayez.')
    return serverError(`post du site ${id}`, error)
  }
}
