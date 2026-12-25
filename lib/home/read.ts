// ─────────────────────────────────────────────────────────────────────────────
// The facts of the home page, all sites together (U2), and the campaigns of a
// site as its « Sujets » screen reads them (U3): the same rows, the same words
// SEO Engine - Supabase, service key, named columns.
// ─────────────────────────────────────────────────────────────────────────────
//
// Every read THROWS: « nothing to do » must never be what an unreadable table
// looks like. The screen then says it could not read.

import { knownOpenAiOutage } from '@/lib/ai/provider'
import { supabaseIndexRequestStore } from '@/lib/indexing/request-store'
import { countRequestsToReview } from '@/lib/keyword-requests/repository'
import { readCampaignKeywords } from '@/lib/keywords/campaign-store'
import { readPaged } from '@/lib/leads/paged'
import { scheduleTimeToMinutes } from '@/lib/scheduler/editorial'
import { createServiceClient } from '@/lib/supabase'
import type { HomeCampaign, HomeFacts } from './state'

const MAX_WAITING_PAGES = 5_000

function fail(what: string, message: string): never {
  throw new Error(`accueil : ${what} (${message})`)
}

export async function readHome(): Promise<HomeFacts> {
  const [sites, campaigns, reviews, requests, session, outage] = await Promise.all([
    activeSites(),
    readCampaigns(null),
    pagesToReview(),
    countRequestsToReview(),
    supabaseIndexRequestStore.session(),
    knownOpenAiOutage(),
  ])
  const nameOf = new Map(sites.map(({ id, name }) => [id, name]))
  return {
    sites,
    campaigns,
    reviews: [...reviews].flatMap(([siteId, count]) => {
      const siteName = nameOf.get(siteId)
      return siteName ? [{ siteId, siteName, pages: count }] : []
    }),
    requests,
    googleStopped: session.status !== 'ok',
    outage,
  }
}

/** The campaigns of a site, or of every site, the newest first, with their pages still to write. */
export async function readCampaigns(siteId: string | null): Promise<HomeCampaign[]> {
  const [campaigns, pages] = await Promise.all([readCampaignKeywords(siteId), plannedPages(siteId)])
  return campaigns.map((campaign) => ({ ...campaign, pages: pages.get(campaign.id) ?? { writing: 0, planned: 0, next: null } }))
}

async function activeSites(): Promise<HomeFacts['sites']> {
  const { data, error } = await createServiceClient().from('sites').select('id, name').eq('is_active', true).order('name')
  if (error) fail('sites illisibles', error.message)
  return data ?? []
}

/** The pages of each campaign still to write; the posts of a Google profile are not pages. */
async function plannedPages(siteId: string | null): Promise<Map<string, HomeCampaign['pages']>> {
  type Count = Array<{ count: number }>
  type Row = { id: string; schedule_time: string | null; writing: Count; planned: Count; next: Array<{ scheduled_date: string }> }
  let query = createServiceClient()
    .from('campaigns')
    .select(
      `id, schedule_time,
       writing:editorial_calendar(count), planned:editorial_calendar(count), next:editorial_calendar(scheduled_date)`
    )
    .eq('writing.status', 'generating')
    .eq('writing.artifact_kind', 'page')
    .eq('planned.status', 'planned')
    .eq('planned.artifact_kind', 'page')
    .eq('next.status', 'planned')
    .eq('next.artifact_kind', 'page')
    .order('scheduled_date', { referencedTable: 'next', ascending: true })
    .limit(1, { referencedTable: 'next' })
  if (siteId) query = query.eq('site_id', siteId)
  const { data, error } = await query.overrideTypes<Row[], { merge: false }>()
  if (error) fail('pages prévues illisibles', error.message)
  return new Map((data ?? []).map(({ id, schedule_time: time, writing, planned, next: [first] }) => [id, {
    writing: writing[0]?.count ?? 0,
    planned: planned[0]?.count ?? 0,
    next: first ? { day: first.scheduled_date, minutes: scheduleTimeToMinutes(time) } : null,
  }]))
}

/**
 * How many written pages wait for an agreement, by site. A campaign that
 * publishes by itself sends its own (listPendingPublishGenerations), and the old
 * requests to rewrite a page are never published (publication/counts.ts).
 */
async function pagesToReview(): Promise<Map<string, number>> {
  type Row = { site_id: string; campaign: { auto_publish: boolean } | null }
  const rows = await readPaged<Row>(MAX_WAITING_PAGES, 'pages à relire', (from, to) =>
    createServiceClient()
      .from('generations')
      .select('site_id, campaign:campaigns(auto_publish)')
      .eq('status', 'generated')
      .not('site_id', 'is', null)
      .or('intent.is.null,intent.neq.refresh')
      .order('id')
      .range(from, to)
      .overrideTypes<Row[], { merge: false }>()
  )
  const counts = new Map<string, number>()
  for (const { site_id: siteId, campaign } of rows) {
    if (!campaign?.auto_publish) counts.set(siteId, (counts.get(siteId) ?? 0) + 1)
  }
  return counts
}
