import { after, NextResponse } from 'next/server'
import { z } from 'zod'
import { MEASURE_REFUSALS } from '@/lib/gbp/maps-state'
import { mapsProfileOfSite } from '@/lib/gbp/maps-store'
import { startMeasure } from '@/lib/gbp/positions'

/**
 * POST /api/sites/<id>/maps-positions — « Mesurer maintenant » (F2).
 *
 * Ten keywords take four minutes: the measure is claimed, answered, then run
 * behind the answer. The screen reads its state from the base.
 *
 *   202 { ok }      it runs
 *   404 { error }   no profile linked to this site
 *   409 { error }   it cannot start: the reason in words
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const profile = z.guid().safeParse(id).success ? await mapsProfileOfSite(id) : null
    if (!profile) return NextResponse.json({ error: 'Aucune fiche n’est reliée à ce site.' }, { status: 404 })
    const started = await startMeasure(profile)
    if ('refusal' in started) return NextResponse.json({ error: MEASURE_REFUSALS[started.refusal] }, { status: 409 })
    after(started.run)
    return NextResponse.json({ ok: true }, { status: 202 })
  } catch (error) {
    console.error(`[maps] mesure du site ${id} :`, error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'L’opération n’a pas abouti. Réessayez dans un instant.' }, { status: 500 })
  }
}
