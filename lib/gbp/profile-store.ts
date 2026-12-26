// ─────────────────────────────────────────────────────────────────────────────
// The Google profiles in base (migration 049)
// SEO Engine - Supabase adapter of lib/gbp/profiles.ts and of its screens.
// ─────────────────────────────────────────────────────────────────────────────
//
// Every read THROWS: a profile that could not be read must never look like a
// site without one, nor like one that lost its reviews.

import { createServiceClient } from '@/lib/supabase'
import { readPaged } from '@/lib/leads/paged'
import { measureOf, type ListedProfile, type ProfileReading, type SearchTerm } from '@/src/core/domain/gbp/profile'
import { parisTime } from '@/src/core/domain/keywords/queue'

const PROFILE_COLUMNS = 'id, site_id, listing, business_name, address_line, verified, listed_at, last_synced_at, read_tried_at, read_outcome, read_detail, posting, posting_every_days'

/** A profile of the account, linked to a site or not. */
export interface Profile {
  id: string
  site_id: string | null
  listing: string
  business_name: string
  address_line: string | null
  verified: boolean
  /** The last time the Google account showed it. */
  listed_at: string
  /** The last reading that succeeded. */
  last_synced_at: string | null
  /** The last one tried, and what stopped it: `ok` when nothing did. */
  read_tried_at: string | null
  read_outcome: string | null
  read_detail: string | null
  /** Its posts: none, read by the owner before they leave, or sent by themselves (F3). */
  posting: 'off' | 'review' | 'auto'
  posting_every_days: number
}

export interface Measure {
  measured_on: string
  rating: number | null
  review_count: number | null
  period_from: string | null
  period_to: string | null
  views: number | null
  views_change: number | null
  interactions: number | null
  interactions_change: number | null
  calls: number | null
  directions: number | null
  website_clicks: number | null
  months: Array<{ month: string; interactions: number }>
  searches: SearchTerm[]
  searches_total: number | null
}

export interface Review {
  id: string
  author: string | null
  rating: number
  body: string | null
  reviewed_on: string | null
  replied: boolean
  /** The owner chose not to answer it: it is no longer waited for. */
  set_aside_at: string | null
  last_seen_on: string
}

/** The port the readings depend on; the Supabase implementation is below. */
export interface ProfileStore {
  saveListed(profiles: readonly ListedProfile[], now: Date): Promise<void>
  /** The profiles linked to a site, the longest unread first. */
  linked(): Promise<Profile[]>
  storeReading(profileId: string, day: string, reading: ProfileReading, now: Date): Promise<void>
  noteFailure(profileId: string, outcome: string, detail: string | null, now: Date): Promise<void>
}

function fail(what: string, message: string): never {
  throw new Error(`fiches Google : ${what} (${message})`)
}

const profiles = () => createServiceClient().from('gbp_profiles')

export const supabaseProfileStore: ProfileStore = {
  async saveListed(listed, now) {
    const rows = listed.map(({ listing, feature, name, address, verified }) => ({
      listing, feature, business_name: name, address_line: address, verified, listed_at: now.toISOString(),
    }))
    const { error } = await profiles().upsert(rows, { onConflict: 'listing' })
    if (error) fail('liste non enregistrée', error.message)
  },

  async linked() {
    const { data, error } = await profiles()
      .select(PROFILE_COLUMNS)
      .not('listing', 'is', null)
      .not('site_id', 'is', null)
      .order('last_synced_at', { ascending: true, nullsFirst: true })
      .overrideTypes<Profile[], { merge: false }>()
    if (error) fail('lecture impossible', error.message)
    return data ?? []
  },

  async storeReading(profileId, day, reading, now) {
    const { error } = await createServiceClient().rpc('gbp_store_reading', {
      p_profile: profileId,
      p_day: day,
      p_measure: measureOf(reading),
      p_reviews: reading.reviews.map(({ key, author, rating, text, reviewedOn, replied }) => ({
        review_key: key, author, rating, body: text, reviewed_on: reviewedOn, replied,
      })),
      p_now: now.toISOString(),
    })
    if (error) fail('mesure non enregistrée', error.message)
  },

  async noteFailure(profileId, outcome, detail, now) {
    const { error } = await profiles()
      .update({ read_tried_at: now.toISOString(), read_outcome: outcome, read_detail: detail?.slice(0, 500) ?? null })
      .eq('id', profileId)
    if (error) fail('tentative non enregistrée', error.message)
  },
}

// ─── For the screens ─────────────────────────────────────────────────────────

/** Every profile the account has shown, by name. */
export async function listProfiles(): Promise<Profile[]> {
  const { data, error } = await profiles()
    .select(PROFILE_COLUMNS)
    .not('listing', 'is', null)
    .order('business_name')
    .limit(200)
    .overrideTypes<Profile[], { merge: false }>()
  if (error) fail('liste illisible', error.message)
  return data ?? []
}

export async function profileOfSite(siteId: string): Promise<Profile | null> {
  const { data, error } = await profiles()
    .select(PROFILE_COLUMNS)
    .eq('site_id', siteId)
    .not('listing', 'is', null)
    .maybeSingle()
    .overrideTypes<Profile, { merge: false }>()
  if (error) fail('fiche illisible', error.message)
  return data
}

export type LinkRefusal = 'unknown' | 'taken'

/** One profile per site, one site per profile (R1): the base holds both. `null` unlinks. */
export async function linkProfile(siteId: string, profileId: string | null): Promise<LinkRefusal | null> {
  const { error } = await createServiceClient().rpc('gbp_link_profile', { p_site: siteId, p_profile: profileId })
  if (!error) return null
  if (error.code === 'P0002') return 'unknown'
  if (error.code === '23505') return 'taken'
  fail('fiche non reliée', error.message)
}

export async function latestMeasure(profileId: string): Promise<Measure | null> {
  const { data, error } = await createServiceClient()
    .from('gbp_measures')
    .select('measured_on, rating, review_count, period_from, period_to, views, views_change, interactions, interactions_change, calls, directions, website_clicks, months, searches, searches_total')
    .eq('profile_id', profileId)
    .order('measured_on', { ascending: false })
    .limit(1)
    .maybeSingle()
    .overrideTypes<Measure, { merge: false }>()
  if (error) fail('mesure illisible', error.message)
  return data
}

const MAX_REVIEWS = 5_000

/** The reviews still on the profile on this day, the most recent first: one Google no longer shows is not told. */
export function reviewsOf(profileId: string, day: string): Promise<Review[]> {
  return readPaged<Review>(MAX_REVIEWS, 'avis de la fiche', (from, to) =>
    createServiceClient()
      .from('gbp_reviews')
      .select('id, author, rating, body, reviewed_on, replied, set_aside_at, last_seen_on')
      .eq('profile_id', profileId)
      .gte('last_seen_on', day)
      .order('reviewed_on', { ascending: false, nullsFirst: false })
      .order('id')
      .range(from, to)
      .overrideTypes<Review[], { merge: false }>()
  )
}

/** How many reviews of at most this many stars still wait for an answer, by profile. */
export async function countAwaited(profiles: ReadonlyArray<Pick<Profile, 'id' | 'last_synced_at'>>, maxRating: number): Promise<Map<string, number>> {
  type Row = { profile_id: string; last_seen_on: string }
  const readOn = new Map(profiles.flatMap(({ id, last_synced_at: at }) => (at ? [[id, parisTime(new Date(at)).day] as const] : [])))
  const rows = await readPaged<Row>(MAX_REVIEWS, 'avis sans réponse', (from, to) =>
    createServiceClient()
      .from('gbp_reviews')
      .select('profile_id, last_seen_on')
      .in('profile_id', [...readOn.keys()])
      .lte('rating', maxRating)
      .eq('replied', false)
      .is('set_aside_at', null)
      .order('id')
      .range(from, to)
      .overrideTypes<Row[], { merge: false }>()
  )
  const counts = new Map<string, number>()
  for (const { profile_id: id, last_seen_on: seen } of rows) {
    if (seen >= (readOn.get(id) ?? '')) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return counts
}

/** False when this site has no such review. */
export async function setReviewAside(siteId: string, reviewId: string, at: Date | null): Promise<boolean> {
  const profile = await profileOfSite(siteId)
  if (!profile) return false
  const { data, error } = await createServiceClient()
    .from('gbp_reviews')
    .update({ set_aside_at: at?.toISOString() ?? null })
    .eq('id', reviewId)
    .eq('profile_id', profile.id)
    .select('id')
  if (error) fail('avis non mis de côté', error.message)
  return (data ?? []).length > 0
}
