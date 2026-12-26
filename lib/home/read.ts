// ─────────────────────────────────────────────────────────────────────────────
// The facts of the home page, all sites together (U2), and the campaigns of a
// site as its « Sujets » screen reads them (U3): the same rows, the same words
// SEO Engine - Supabase, service key, named columns.
// ─────────────────────────────────────────────────────────────────────────────
//
// Every read THROWS: « nothing to do » must never be what an unreadable table
// looks like. The screen then says it could not read.

import { knownOpenAiOutage } from '@/lib/ai/provider'
import { HAS_CREDENTIALS } from '@/lib/db'
import { followedBy, measuresOf } from '@/lib/gbp/maps-store'
import { unsettledPosts } from '@/lib/gbp/post-store'
import { awaitedPost } from '@/lib/gbp/posts-state'
import { countAwaited, supabaseProfileStore } from '@/lib/gbp/profile-store'
import { LOW_RATING } from '@/lib/gbp/state'
import { supabaseIndexRequestStore } from '@/lib/indexing/request-store'
import { countRequestsToReview } from '@/lib/keyword-requests/repository'
import { readCampaignKeywords } from '@/lib/keywords/campaign-store'
import { readPaged } from '@/lib/leads/paged'
import { scheduleTimeToMinutes } from '@/lib/scheduler/editorial'
import { createServiceClient } from '@/lib/supabase'
import { setbackOf, trackOf } from '@/src/core/domain/gbp/ranking'
import type { HomeCampaign, HomeFacts, HomeProfile, HomeSite } from './state'

const MAX_WAITING_PAGES = 5_000

function fail(what: string, message: string): never {
  throw new Error(`accueil : ${what} (${message})`)
}

export async function readHome(): Promise<HomeFacts> {
  const [{ sites, disabled }, campaigns, reviews, profiles, requests, session, outage] = await Promise.all([
    readSites(),
    readCampaigns(null),
    pagesToReview(),
    watchedProfiles(new Date()),
    countRequestsToReview(),
    supabaseIndexRequestStore.session(),
    knownOpenAiOutage(),
  ])
  const nameOf = new Map(sites.map(({ id, name }) => [id, name]))
  return {
    sites,
    disabled,
    campaigns,
    reviews: [...reviews].flatMap(([siteId, count]) => {
      const siteName = nameOf.get(siteId)
      return siteName ? [{ siteId, siteName, pages: count }] : []
    }),
    profiles: profiles.flatMap((profile) => {
      const siteName = nameOf.get(profile.siteId)
      return siteName ? [{ ...profile, siteName }] : []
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

/** A WordPress theme dresses the page by itself; on a repository, it is the tool that must know how. */
const IS_DESCRIBED = 'type.eq.wordpress,repo_profile.not.is.null'

/** Every site with what it lacks. A secret or the reading of a repository are only tested for presence, never read. */
async function readSites(): Promise<Pick<HomeFacts, 'sites' | 'disabled'>> {
  type Row = {
    id: string
    name: string
    is_active: boolean
    google: { gsc_site_url: string | null; gsc_last_sync_status: string | null } | null
    known: Array<{ count: number }>
  }
  const sites = () => createServiceClient().from('sites')
  const [rows, ready, described] = await Promise.all([
    sites()
      .select('id, name, is_active, google:google_connections(gsc_site_url, gsc_last_sync_status), known:site_pages(count)')
      .eq('known.origin', 'crawl')
      .order('name')
      .overrideTypes<Row[], { merge: false }>(),
    sites().select('id').or(HAS_CREDENTIALS),
    sites().select('id').or(IS_DESCRIBED),
  ])
  for (const { error } of [rows, ready, described]) if (error) fail('sites illisibles', error.message)

  const [withAccess, withModel] = [ready, described].map(({ data }) => new Set((data ?? []).map(({ id }) => id as string)))
  const all = rows.data ?? []
  return {
    sites: all.filter((site) => site.is_active).map(({ id, name, google, known }) => ({
      id,
      name,
      access: withAccess.has(id),
      described: withModel.has(id),
      google: googleState(google),
      read: (known[0]?.count ?? 0) > 0,
    })),
    disabled: all.filter((site) => !site.is_active).map(({ id, name }) => ({ id, name })),
  }
}

function googleState(connection: { gsc_site_url: string | null; gsc_last_sync_status: string | null } | null): HomeSite['google'] {
  if (!connection) return 'missing'
  if (!connection.gsc_site_url) return 'unchosen'
  return connection.gsc_last_sync_status === 'failed' ? 'failing' : 'ok'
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

/** The last measure, and the one a week before it, even after two weeks missed. */
const MAPS_HISTORY_DAYS = 30

/** What the linked Google profiles ask for: reviews to answer, places lost, a post to read. */
async function watchedProfiles(now: Date): Promise<Array<Omit<HomeProfile, 'siteName'>>> {
  const profiles = await supabaseProfileStore.linked()
  if (profiles.length === 0) return []
  const ids = profiles.map(({ id }) => id)
  const [lowReviews, keywords, posts] = await Promise.all([countAwaited(profiles, LOW_RATING), followedBy(ids), unsettledPosts(ids)])
  const since = new Date(now.getTime() - MAPS_HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10)
  const measures = await measuresOf(keywords.map(({ id }) => id), since)

  return profiles.flatMap(({ id: profileId, site_id: siteId }) => siteId === null ? [] : [{
    siteId,
    lowReviews: lowReviews.get(profileId) ?? 0,
    setbacks: keywords.filter(({ profile_id: owner }) => owner === profileId).flatMap(({ id, keyword }) => {
      const setback = setbackOf(trackOf(measures.get(id) ?? []), now)
      return setback ? [{ keyword, ...setback }] : []
    }),
    post: awaitedPost(posts.filter(({ profile_id: owner }) => owner === profileId), now),
  }])
}
