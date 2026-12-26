import { NextResponse } from 'next/server'
import { settleDoubt } from '@/lib/gbp/posting'
import { SENDING_REFUSALS } from '@/lib/gbp/posts-state'
import { GESTURE_PROBLEMS } from '@/lib/gbp/state'
import { NO_PROFILE, postingProfileOf, refuse, serverError } from '../shared'

/**
 * POST /api/sites/<id>/posts/verification — reads on Google what became of the
 * post in doubt (F3). Half a minute; nothing is sent.
 *
 *   404 { error }   no profile linked to this site
 *   503 { error }   Google did not show the list: the reason in words
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const profile = await postingProfileOf(id)
    if (!profile) return refuse(404, NO_PROFILE)
    const outcome = await settleDoubt(profile)
    if (outcome === 'off' || outcome === 'stopped') return refuse(503, SENDING_REFUSALS[outcome])
    if (outcome in GESTURE_PROBLEMS) return refuse(503, GESTURE_PROBLEMS[outcome as keyof typeof GESTURE_PROBLEMS])
    if (outcome === 'in_doubt') return refuse(503, 'Google ne le montre toujours pas. Réessayez dans une heure : l’outil regarde aussi à chaque passage.')
    return NextResponse.json({ ok: true })
  } catch (error) {
    return serverError(`vérification du post du site ${id}`, error)
  }
}
