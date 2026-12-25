// ─────────────────────────────────────────────────────────────────────────────
// What the « Pages » screen reads (U4)
// SEO Engine - Supabase, service key, named columns.
// ─────────────────────────────────────────────────────────────────────────────
//
// Like lib/home/read.ts, every read THROWS: « no page » must never be what an
// unreadable table looks like. The text of a page stays in the database until
// someone opens it (`stored` only says it is there).

import { readPaged } from '@/lib/leads/paged'
import { countHtmlWords } from '@/lib/pipeline/word-count'
import { planItemActionKind, scheduleTimeToMinutes } from '@/lib/scheduler/editorial'
import type { ResearchResponse } from '@/lib/serp/research-response'
import { toResearchResponse } from '@/lib/serp/research-view'
import { createServiceClient } from '@/lib/supabase'
import type { EditorialSlot, GenerationIntent, GenerationStatus, PlanItemBrief, RefusalKind, Site } from '@/lib/types'
import { parseDuplicateVerdict } from '@/src/core/domain/existing/verdict'
import type { IndexState } from '@/src/core/domain/indexing/status'
import { readPage, type ReadingBlock } from './reading'
import type { PagesFacts } from './state'

/** Far above what one site holds; past it, the oldest attempts are left out. */
const MAX_ATTEMPTS = 5_000
const MAX_DAYS = 5_000

export async function readPagesFacts(site: Pick<Site, 'id' | 'type' | 'auto_promote'>): Promise<PagesFacts> {
  const [campaigns, written, indexed] = await Promise.all([campaignsOf(site.id), attemptsOf(site.id), indexStatesOf(site.id)])
  const [slots, items] = await Promise.all([
    slotsOf(campaigns.map(({ id }) => id)),
    planItems(campaigns.flatMap(({ current_cycle_id: plan }) => plan ?? [])),
  ])
  return {
    site: { type: site.type, autoPromote: site.auto_promote === true },
    campaigns: campaigns.map((campaign) => ({
      id: campaign.id,
      active: campaign.is_active,
      autoPublish: campaign.auto_publish,
      asDraft: campaign.publish_status !== 'publish',
      minutes: scheduleTimeToMinutes(campaign.schedule_time),
    })),
    slots: slots.map((slot) => {
      const item = slot.plan_item_id ? items.get(slot.plan_item_id) : undefined
      return {
        id: slot.id,
        campaignId: slot.campaign_id,
        status: slot.status,
        day: slot.scheduled_date,
        keyword: slot.target_keyword,
        subjectId: slot.subject_id,
        writtenId: slot.generation_id,
        error: slot.error_message,
        plan: item ? { title: item.proposed_title, path: `/${item.proposed_slug.replace(/^\/+/, '')}`, outline: item.outline, fromClient: Boolean(item.client_request_id) } : null,
      }
    }),
    written: written.map((attempt) => ({
      id: attempt.id,
      campaignId: attempt.campaign_id,
      status: attempt.status,
      title: attempt.title,
      slug: attempt.slug,
      keyword: attempt.focus_keyword,
      url: attempt.published_url,
      createdAt: attempt.created_at,
      publishedAt: attempt.published_at,
      live: attempt.publish_live,
      notes: attempt.publish_notes ?? [],
      refusalKind: attempt.refusal_kind,
      error: attempt.error_message,
      rewrite: attempt.intent === 'refresh',
      stored: attempt.stored !== null,
      indexed: indexed.get(attempt.id) ?? null,
    })),
  }
}

type CampaignRow = {
  id: string
  is_active: boolean
  auto_publish: boolean
  publish_status: string
  schedule_time: string | null
  current_cycle_id: string | null
}

async function campaignsOf(siteId: string): Promise<CampaignRow[]> {
  const { data, error } = await createServiceClient()
    .from('campaigns')
    .select('id, is_active, auto_publish, publish_status, schedule_time, current_cycle_id')
    .eq('site_id', siteId)
    .overrideTypes<CampaignRow[], { merge: false }>()
  if (error) throw new Error(`pages : campagnes illisibles (${error.message})`)
  return data ?? []
}

type SlotRow = {
  id: string
  campaign_id: string
  status: EditorialSlot['status']
  scheduled_date: string
  target_keyword: string | null
  subject_id: string | null
  plan_item_id: string | null
  generation_id: string | null
  error_message: string | null
}

async function slotsOf(campaignIds: readonly string[]): Promise<SlotRow[]> {
  if (campaignIds.length === 0) return []
  return readPaged<SlotRow>(MAX_DAYS, 'pages : jours du calendrier', (from, to) =>
    createServiceClient()
      .from('editorial_calendar')
      .select('id, campaign_id, status, scheduled_date, target_keyword, subject_id, plan_item_id, generation_id, error_message')
      .in('campaign_id', [...campaignIds])
      .eq('artifact_kind', 'page')
      .neq('status', 'skipped')
      .order('scheduled_date', { ascending: false })
      .order('id')
      .range(from, to)
      .overrideTypes<SlotRow[], { merge: false }>()
  )
}

type AttemptRow = {
  id: string
  campaign_id: string | null
  status: GenerationStatus
  title: string | null
  slug: string | null
  focus_keyword: string | null
  published_url: string | null
  published_at: string | null
  publish_live: boolean | null
  publish_notes: string[] | null
  refusal_kind: RefusalKind | null
  error_message: string | null
  intent: GenerationIntent | null
  created_at: string
  /** One field of the stored page, to know it is there without reading it. */
  stored: string | null
}

const ATTEMPT_COLUMNS =
  'id, campaign_id, status, title, slug, focus_keyword, published_url, published_at, publish_live, publish_notes, refusal_kind, error_message, intent, created_at, stored:page_payload->>slug'

function attemptsOf(siteId: string): Promise<AttemptRow[]> {
  return readPaged<AttemptRow>(MAX_ATTEMPTS, 'pages : pages écrites', (from, to) =>
    createServiceClient()
      .from('generations')
      .select(ATTEMPT_COLUMNS)
      .eq('site_id', siteId)
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, to)
      .overrideTypes<AttemptRow[], { merge: false }>()
  )
}

/** What Google last said of the pages the tool wrote. */
async function indexStatesOf(siteId: string): Promise<Map<string, IndexState>> {
  type Row = { generation_id: string; state: IndexState }
  const rows = await readPaged<Row>(MAX_ATTEMPTS, 'pages : état dans Google', (from, to) =>
    createServiceClient()
      .from('page_indexing')
      .select('generation_id, state')
      .eq('site_id', siteId)
      .not('generation_id', 'is', null)
      .order('id')
      .range(from, to)
      .overrideTypes<Row[], { merge: false }>()
  )
  return new Map(rows.map(({ generation_id: id, state }) => [id, state]))
}

async function planItems(planIds: readonly string[]): Promise<Map<string, PlanItemBrief>> {
  if (planIds.length === 0) return new Map()
  type Row = { plan_data: PlanItemBrief[] | null }
  const { data, error } = await createServiceClient()
    .from('cycle_plans')
    .select('plan_data')
    .in('id', [...planIds])
    .overrideTypes<Row[], { merge: false }>()
  if (error) throw new Error(`pages : plans illisibles (${error.message})`)
  const items = (data ?? []).flatMap(({ plan_data: plan }) => plan ?? [])
  return new Map(items.filter((item) => planItemActionKind(item) === 'create').map((item) => [item.id, item]))
}

// ─── One page, opened ────────────────────────────────────────────────────────

export interface PageText {
  /** As Google shows them. */
  title: string
  description: string
  words: number
  blocks: ReadingBlock[]
  /** The pages of the site it comes close to, without being held for it. */
  close: string[]
  research: ResearchResponse
}

/** Null when there is no such page, or when its text was not kept. */
export async function readPageText(id: string): Promise<PageText | null> {
  type Row = {
    title: string | null
    description: string | null
    html: string | null
    research: unknown
    coverage: unknown
    duplicate_verdict: unknown
    site: { url: string } | null
  }
  const { data, error } = await createServiceClient()
    .from('generations')
    .select(
      `title:page_payload->>title, description:page_payload->>metaDescription, html:page_payload->>htmlContent,
       research:page_payload->searchResearch, coverage:page_payload->coverageCheck, duplicate_verdict, site:sites(url)`
    )
    .eq('id', id)
    .maybeSingle()
    .overrideTypes<Row, { merge: false }>()
  if (error) throw new Error(`page ${id} illisible (${error.message})`)
  if (!data?.html) return null
  const close = parseDuplicateVerdict(data.duplicate_verdict)?.matches.map(({ entryPath }) => entryPath) ?? []
  return {
    title: data.title ?? '',
    description: data.description ?? '',
    words: countHtmlWords(data.html),
    blocks: readPage(data.html, data.site?.url ?? null),
    close: [...new Set(close)],
    research: toResearchResponse(data),
  }
}
