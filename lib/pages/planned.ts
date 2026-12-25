// ─────────────────────────────────────────────────────────────────────────────
// Moving and cancelling a page that is planned (U4)
// SEO Engine - Supabase, service key.
// ─────────────────────────────────────────────────────────────────────────────
//
// The scheduler takes a planned day with a compare-and-swap on `planned`
// (claimEditorialSlot); so do these two. A page it has just started to write is
// left alone, and the operator is told so.
//
// A page cancelled is a subject refused: given back to the queue, the next plan
// would bring the same page again. « Sujets » keeps it under what was refused,
// where one click takes it back.

import { getPlanItemBrief } from '@/lib/db'
import { BuildInProgressError, decideSubjects } from '@/lib/keywords/campaign-store'
import { createServiceClient } from '@/lib/supabase'

export type PlannedRefusal = 'not_found' | 'not_planned' | 'from_client' | 'busy'

const CANCELLED = 'Annulée depuis « Pages ».'

interface PlannedSlot {
  id: string
  status: string
  campaign_id: string
  subject_id: string | null
  plan_item_id: string | null
  campaign: { current_cycle_id: string | null } | null
}

/** `day`: `YYYY-MM-DD`, checked by the caller. */
export async function movePlannedPage(id: string, day: string): Promise<'moved' | Exclude<PlannedRefusal, 'from_client' | 'busy'>> {
  const slot = await slotOf(id)
  if (!slot) return 'not_found'
  return (await changeSlot(id, 'planned', { scheduled_date: day })) ? 'moved' : 'not_planned'
}

export async function cancelPlannedPage(id: string): Promise<'cancelled' | PlannedRefusal> {
  const slot = await slotOf(id)
  if (!slot) return 'not_found'
  if (slot.status !== 'planned') return 'not_planned'
  const item = await getPlanItemBrief(slot.campaign_id, slot.plan_item_id ?? undefined, slot.campaign?.current_cycle_id)
  // The client was told it is coming: it is refused where the client reads the answer.
  if (item?.client_request_id) return 'from_client'

  if (!(await changeSlot(id, 'planned', { status: 'skipped', error_message: CANCELLED }))) return 'not_planned'
  if (!slot.subject_id) return 'cancelled'
  try {
    await decideSubjects(slot.campaign_id, [slot.subject_id], 'discarded')
    return 'cancelled'
  } catch (error) {
    // Half a cancellation would plan the same page again: the day is given back.
    await changeSlot(id, 'skipped', { status: 'planned', error_message: null })
    if (error instanceof BuildInProgressError) return 'busy'
    throw error
  }
}

async function slotOf(id: string): Promise<PlannedSlot | null> {
  const { data, error } = await createServiceClient()
    .from('editorial_calendar')
    .select('id, status, campaign_id, subject_id, plan_item_id, campaign:campaigns(current_cycle_id)')
    .eq('id', id)
    .eq('artifact_kind', 'page')
    .maybeSingle()
    .overrideTypes<PlannedSlot, { merge: false }>()
  if (error) throw new Error(`page prévue ${id} illisible (${error.message})`)
  return data
}

/** False when the page is no longer in the state it was seen in. */
async function changeSlot(id: string, from: 'planned' | 'skipped', values: { scheduled_date?: string; status?: string; error_message?: string | null }): Promise<boolean> {
  const { data, error } = await createServiceClient()
    .from('editorial_calendar')
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', from)
    .select('id')
  if (error) throw new Error(`page prévue ${id} non modifiée (${error.message})`)
  return (data?.length ?? 0) > 0
}
