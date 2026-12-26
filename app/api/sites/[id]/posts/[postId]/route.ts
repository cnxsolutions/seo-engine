import { NextResponse } from 'next/server'
import { changePost } from '@/lib/gbp/post-store'
import { isId, MOVED, readText, refuse, serverError } from '../shared'

/**
 * /api/sites/<id>/posts/<postId> — a post that has not left yet (F3).
 *
 *   PUT { text }   keeps the text as typed
 *   DELETE         sets it aside: the next one will not say the same
 *
 *   404 { error }   no such post on this site
 *   409 { error }   it has left meanwhile
 */

type Context = { params: Promise<{ id: string; postId: string }> }

async function change({ params }: Context, wanted: Parameters<typeof changePost>[2]) {
  const { id, postId } = await params
  if (!isId(id) || !isId(postId)) return refuse(404, 'Post introuvable.')
  try {
    return (await changePost(id, postId, wanted)) ? NextResponse.json({ ok: true }) : refuse(409, MOVED)
  } catch (error) {
    return serverError(`post ${postId}`, error)
  }
}

export async function PUT(req: Request, context: Context) {
  const read = await readText(req)
  return 'problem' in read ? refuse(422, read.problem) : change(context, { summary: read.text })
}

export const DELETE = (_req: Request, context: Context) => change(context, { status: 'discarded' })
