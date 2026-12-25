// ─────────────────────────────────────────────────────────────────────────────
// What the « Sujets » screen shows of one campaign (U3)
// SEO Engine - Supabase, service key, named columns.
// ─────────────────────────────────────────────────────────────────────────────
//
// Like ./read.ts, every read THROWS: « nothing to choose » must never be what
// an unreadable table looks like.

import { getCampaignByIdSafe, getCyclePlanById } from '@/lib/db'
import { listWaitingRequests } from '@/lib/keyword-requests/repository'
import { readKeywordBoard, type StoredKeyword, type StoredSubject } from '@/lib/keywords/campaign-store'
import { readValidatedOffer } from '@/lib/offer/repository'
import { planItemActionKind, scheduleTimeToMinutes, writingDays } from '@/lib/scheduler/editorial'
import { createServiceClient } from '@/lib/supabase'
import type { EditorialSlot, PlanItemBrief } from '@/lib/types'
import type { DiscardReason } from '@/src/core/domain/keywords/selection'
import { publicationModeOf, rhythmLabel } from './campaign-summary'
import type { HomeCampaign } from './state'
import type { CampaignSetup } from './steps'

/** A page that has its day, until it is online. */
export interface UpcomingPage {
  id: string
  keyword: string
  /** `YYYY-MM-DD` */
  day: string
  state: 'planned' | 'writing' | 'written' | 'failed'
  fromClient: boolean
  /** Null when its plan is gone. */
  brief: { title: string; path: string; outline: string[] } | null
}

export interface SubjectsScreen {
  campaign: HomeCampaign
  setup: CampaignSetup
  siteUrl: string | null
  /** The pages go online by themselves once written. */
  autoPublish: boolean
  /** Best first, whatever became of them. */
  subjects: StoredSubject[]
  keywords: StoredKeyword[]
  /** What the last research set aside by itself, counted by reason. */
  discarded: { research: string; counts: Partial<Record<DiscardReason, number>> } | null
  upcoming: UpcomingPage[]
  /** Client requests that wait for a page. */
  requests: number
  /** The plan under way took every day it had: the subjects left out come after it. */
  planFull: boolean
  /** What launching the writing now would fill, and at what hour. */
  days: string[]
  minutes: number
}

/** Null when the campaign was deleted since it was listed. */
export async function readSubjectsScreen(campaign: HomeCampaign, now: Date): Promise<SubjectsScreen | null> {
  const [row, board, offer, requests, slots] = await Promise.all([
    getCampaignByIdSafe(campaign.id),
    readKeywordBoard(campaign.id),
    readValidatedOffer(campaign.id),
    listWaitingRequests(campaign.id),
    upcomingSlots(campaign.id),
  ])
  if (!row) return null
  const plan = row.current_cycle_id ? await getCyclePlanById(row.current_cycle_id) : null
  const pages = (plan?.plan_data ?? []).filter((item) => planItemActionKind(item) === 'create')
  const minutes = scheduleTimeToMinutes(row.schedule_time)
  const { built, subjects, keywords } = board
  return {
    campaign,
    setup: {
      services: offer?.services.length ?? null,
      built: built && { at: built.built_at, summary: built.summary },
      rhythm: rhythmLabel(row, minutes),
      publication: publicationModeOf(row.site, row),
    },
    siteUrl: row.site?.url ?? null,
    autoPublish: row.auto_publish,
    subjects,
    keywords,
    discarded: built && { research: built.id, counts: built.summary.discarded ?? {} },
    upcoming: upcomingPages(slots, pages, campaign.active),
    requests: requests.length,
    planFull: plan?.cycle_started_at ? pages.length >= writingDays(row, new Date(plan.cycle_started_at)).length : false,
    days: writingDays(row, now),
    minutes,
  }
}

type SlotRow = { id: string; status: EditorialSlot['status']; scheduled_date: string; target_keyword: string | null; subject_id: string | null; plan_item_id: string | null }

/** A plan holds sixty pages at most (lib/scheduler/editorial.ts); those written or failed since stay a while. */
const MAX_UPCOMING = 200

async function upcomingSlots(campaignId: string): Promise<SlotRow[]> {
  const { data, error } = await createServiceClient()
    .from('editorial_calendar')
    .select('id, status, scheduled_date, target_keyword, subject_id, plan_item_id')
    .eq('campaign_id', campaignId)
    .eq('artifact_kind', 'page')
    .in('status', ['planned', 'generating', 'generated', 'failed'])
    // Before the subjects (M5), a page written or failed belongs to the old plans: no longer shown (U3).
    .or('subject_id.not.is.null,status.in.(planned,generating)')
    .order('scheduled_date')
    .order('id')
    .limit(MAX_UPCOMING)
    .overrideTypes<SlotRow[], { merge: false }>()
  if (error) throw new Error(`sujets : pages prévues illisibles (${error.message})`)
  return data ?? []
}

const STATES: Partial<Record<EditorialSlot['status'], UpcomingPage['state']>> = {
  planned: 'planned',
  generating: 'writing',
  generated: 'written',
  failed: 'failed',
}

/**
 * A page nobody chose is shown only while the tool will write it: once the
 * campaign is paused, resuming it removes that page.
 */
export function upcomingPages(slots: readonly SlotRow[], items: readonly PlanItemBrief[], active: boolean): UpcomingPage[] {
  const briefs = new Map(items.map((item) => [item.id, item]))
  return slots.flatMap(({ id, status, scheduled_date: day, target_keyword: keyword, subject_id: subject, plan_item_id: item }) => {
    const state = STATES[status]
    const brief = item ? briefs.get(item) : undefined
    const fromClient = Boolean(brief?.client_request_id)
    if (!state || !keyword || !(subject || fromClient || active)) return []
    return [{
      id, keyword, day, state, fromClient,
      brief: brief ? { title: brief.proposed_title, path: `/${brief.proposed_slug.replace(/^\/+/, '')}`, outline: brief.outline } : null,
    }]
  })
}
