import { NextResponse } from 'next/server'
import { z } from 'zod'
import { readPageText } from '@/lib/pages/read'

/**
 * GET /api/generations/<id>/text — a written page, to be read before it is
 * published (U4): text laid out in blocks, never its HTML. Read when the
 * operator opens it, one page at a time. Behind the tool's access barrier
 * (proxy.ts), like every /api route outside the client space.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const missing = () => NextResponse.json({ error: 'Le texte de cette page n’a pas été gardé.' }, { status: 404 })
  if (!z.guid().safeParse(id).success) return missing()
  try {
    const text = await readPageText(id)
    return text ? NextResponse.json(text) : missing()
  } catch (error) {
    console.error('[pages] lecture impossible :', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Cette page n’a pas pu être lue. Réessayez dans un instant.' }, { status: 500 })
  }
}
