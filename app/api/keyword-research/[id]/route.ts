import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getKeywordRun, readKeywordMetrics } from '@/lib/keywords/store'

/**
 * GET /api/keyword-research/<run> — one search and the volumes it brought back,
 * in Google's order (the seeds first). Behind the tool's access barrier
 * (proxy.ts).
 *
 *   200 { run, metrics }   metrics empty while the search waits or if it failed
 *   400                    not a run id
 *   404                    no such run
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.guid().safeParse(id).success) {
    return NextResponse.json({ error: 'Recherche introuvable.' }, { status: 400 })
  }

  try {
    const run = await getKeywordRun(id)
    if (!run) return NextResponse.json({ error: 'Recherche introuvable.' }, { status: 404 })

    const byKeyword = new Map((await readKeywordMetrics(run.keywords)).map((row) => [row.keywordNormalized, row]))
    const metrics = run.keywords.flatMap((keyword) => byKeyword.get(keyword) ?? [])
    return NextResponse.json({ run, metrics })
  } catch (error) {
    console.error('[mots-cles] recherche illisible', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'La recherche n’a pas pu être lue. Réessayez dans un instant.' }, { status: 500 })
  }
}
