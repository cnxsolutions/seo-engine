import { after, NextResponse } from 'next/server'
import { changePost } from '@/lib/gbp/post-store'
import { startSending } from '@/lib/gbp/posting'
import { SENDING_REFUSALS } from '@/lib/gbp/posts-state'
import { isId, MOVED, NO_PROFILE, postingProfileOf, readText, refuse, serverError } from '../../shared'

/**
 * POST /api/sites/<id>/posts/<postId>/publication { text } — « Publier sur Google » (F3).
 *
 * The text sent is the one on the screen. The sending is claimed, answered, then
 * run behind the answer: it takes a minute. The screen reads its state from the base.
 *
 *   202 { ok }      it is on its way
 *   404 { error }   no profile linked to this site
 *   409 { error }   it cannot leave: the reason in words
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; postId: string }> }) {
  const { id, postId } = await params
  const read = await readText(req)
  if ('problem' in read) return refuse(422, read.problem)
  try {
    const profile = isId(postId) ? await postingProfileOf(id) : null
    if (!profile) return refuse(404, NO_PROFILE)
    if (!(await changePost(id, postId, { summary: read.text }))) return refuse(409, MOVED)
    const started = await startSending(profile, postId)
    if ('refusal' in started) return refuse(409, SENDING_REFUSALS[started.refusal])
    after(started.run)
    return NextResponse.json({ ok: true }, { status: 202 })
  } catch (error) {
    return serverError(`envoi du post ${postId}`, error)
  }
}
