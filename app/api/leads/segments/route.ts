import { NextResponse } from 'next/server'
import { z } from 'zod'
import { readJson } from '@/lib/client-space/schemas'
import { TRACKING_TEXT } from '@/lib/leads/labels'
import { startSegment, stopSegment } from '@/lib/leads/tracking'
import { ACTIVITY_GROUPS, REGIONS } from '@/src/core/domain/leads/tracking'

/**
 * POST /api/leads/segments — the operator switches a segment (activity ×
 * region) to automatic sending, or back to validation by hand (SUIV-3).
 * Behind the operator gate. The server decides: a segment goes automatic only
 * on figures that prove it (`canGoAutomatic`), whatever the screen showed.
 *
 *   200 { automatic }   written, or already so
 *   400                 not a gesture, or not a segment
 *   409 { error }       the figures do not allow it (any more)
 */
const SegmentBody = z.object({
  activityGroup: z.enum(ACTIVITY_GROUPS),
  region: z.enum(REGIONS),
  action: z.enum(['on', 'off']),
})

export async function POST(req: Request) {
  const parsed = SegmentBody.safeParse(await readJson(req))
  if (!parsed.success) return NextResponse.json({ error: TRACKING_TEXT.failed }, { status: 400 })
  const { activityGroup, region, action } = parsed.data

  try {
    if (action === 'off') {
      await stopSegment(activityGroup, region, 'manual')
      console.info(`[leads] segment ${activityGroup} × ${region} repassé en validation manuelle par l'opérateur`)
      return NextResponse.json({ automatic: false })
    }
    const outcome = await startSegment(activityGroup, region)
    if (outcome.kind === 'not_eligible') return NextResponse.json({ error: TRACKING_TEXT.notEligible }, { status: 409 })
    if (outcome.kind === 'done') console.info(`[leads] segment ${activityGroup} × ${region} passé en automatique par l'opérateur`)
    return NextResponse.json({ automatic: true })
  } catch (error) {
    console.error('[leads] segment :', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: TRACKING_TEXT.failed }, { status: 500 })
  }
}
