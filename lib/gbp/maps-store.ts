// ─────────────────────────────────────────────────────────────────────────────
// The followed keywords and their places on Google Maps, in base (migration 049)
// SEO Engine - Supabase adapter of lib/gbp/positions.ts and of its screen.
// ─────────────────────────────────────────────────────────────────────────────
//
// Every read THROWS: « could not be read » must never look like « nowhere ».

import { createServiceClient } from '@/lib/supabase'
import { readPaged } from '@/lib/leads/paged'
import { normalizeKeyword } from '@/src/core/domain/keywords/planner'
import { MEASURE_LOST_AFTER_MS, type MeasureAttempt, type Measured, type Point, type Position } from '@/src/core/domain/gbp/ranking'

export interface MapsProfile extends MeasureAttempt {
  id: string
  site_id: string | null
  business_name: string
  feature: string
  address_line: string | null
  ranked_detail: string | null
  /** The town the place is seen from, and its centre once Maps gave it. */
  search_area: string | null
  search_lat: number | null
  search_lng: number | null
}

export interface LocalKeyword {
  id: string
  keyword: string
  keyword_key: string
  service: string | null
  source: 'tool' | 'owner'
  tracked: boolean
}

export interface Proposal {
  keyword: string
  service: string
}

/** The port the weekly measure depends on; the Supabase implementation is below. */
export interface PositionStore {
  /** The profiles linked to a site that follow at least one keyword. */
  followed(): Promise<MapsProfile[]>
  trackedKeywords(profileId: string): Promise<Array<Pick<LocalKeyword, 'id' | 'keyword'>>>
  /** Takes the measure for oneself; false when one is already running. */
  claim(profileId: string, now: Date): Promise<boolean>
  savePoint(profileId: string, area: string, point: Point): Promise<void>
  savePositions(day: string, positions: ReadonlyArray<Position & { keywordId: string }>): Promise<void>
  finish(profileId: string, outcome: string, detail: string | null): Promise<void>
}

const PROFILE_COLUMNS = 'id, site_id, business_name, feature, address_line, ranked_tried_at, ranked_outcome, ranked_detail, search_area, search_lat, search_lng'
const KEYWORD_COLUMNS = 'id, keyword, keyword_key, service, source, tracked'

function fail(what: string, message: string): never {
  throw new Error(`place sur Maps : ${what} (${message})`)
}

const profiles = () => createServiceClient().from('gbp_profiles')
const keywords = () => createServiceClient().from('local_keywords')

async function update(profileId: string, values: Record<string, unknown>): Promise<void> {
  const { error } = await profiles().update(values).eq('id', profileId)
  if (error) fail('fiche non mise à jour', error.message)
}

export const supabasePositionStore: PositionStore = {
  async followed() {
    const { data, error } = await profiles()
      .select(`${PROFILE_COLUMNS}, followed:local_keywords!inner(id)`)
      .not('site_id', 'is', null)
      .not('feature', 'is', null)
      .eq('followed.tracked', true)
      .order('ranked_tried_at', { ascending: true, nullsFirst: true })
      .overrideTypes<MapsProfile[], { merge: false }>()
    if (error) fail('fiches illisibles', error.message)
    return data ?? []
  },

  async trackedKeywords(profileId) {
    const { data, error } = await keywords().select('id, keyword').eq('profile_id', profileId).eq('tracked', true).order('keyword').overrideTypes<Array<{ id: string; keyword: string }>, { merge: false }>()
    if (error) fail('mots-clés illisibles', error.message)
    return data ?? []
  },

  async claim(profileId, now) {
    const lost = new Date(now.getTime() - MEASURE_LOST_AFTER_MS).toISOString()
    const { data, error } = await profiles()
      .update({ ranked_outcome: 'running', ranked_detail: null, ranked_tried_at: now.toISOString() })
      .eq('id', profileId)
      .or(`ranked_outcome.is.null,ranked_outcome.neq.running,ranked_tried_at.lt.${lost}`)
      .select('id')
    if (error) fail('mesure non prise', error.message)
    return (data ?? []).length > 0
  },

  savePoint: (profileId, area, { lat, lng }) => update(profileId, { search_area: area, search_lat: lat, search_lng: lng }),

  async savePositions(day, positions) {
    const rows = positions.map(({ keywordId, outcome, rank, read, leaders }) => ({ keyword_id: keywordId, measured_on: day, outcome, rank, results_read: read, leaders }))
    const rankings = () => createServiceClient().from('local_rankings')
    const read = rows.filter(({ outcome }) => outcome !== 'unreadable')
    const missed = rows.filter(({ outcome }) => outcome === 'unreadable')
    // A second try the same day that reads nothing never erases a place read before it.
    const answers = await Promise.all([
      read.length > 0 && rankings().upsert(read, { onConflict: 'keyword_id,measured_on' }),
      missed.length > 0 && rankings().upsert(missed, { onConflict: 'keyword_id,measured_on', ignoreDuplicates: true }),
    ])
    const error = answers.find((answer) => answer && answer.error)
    if (error && error.error) fail('places non enregistrées', error.error.message)
  },

  finish: (profileId, outcome, detail) => update(profileId, { ranked_outcome: outcome, ranked_detail: detail?.slice(0, 500) ?? null }),
}

// ─── For the screen ──────────────────────────────────────────────────────────

export async function mapsProfileOfSite(siteId: string): Promise<MapsProfile | null> {
  const { data, error } = await profiles().select(PROFILE_COLUMNS).eq('site_id', siteId).not('feature', 'is', null).maybeSingle().overrideTypes<MapsProfile, { merge: false }>()
  if (error) fail('fiche illisible', error.message)
  return data
}

export async function keywordsOf(profileId: string): Promise<LocalKeyword[]> {
  const { data, error } = await keywords().select(KEYWORD_COLUMNS).eq('profile_id', profileId).order('service', { nullsFirst: false }).order('keyword').limit(200).overrideTypes<LocalKeyword[], { merge: false }>()
  if (error) fail('mots-clés illisibles', error.message)
  return data ?? []
}

/** The followed keywords of several profiles, ten each at most. */
export async function followedBy(profileIds: readonly string[]): Promise<Array<Pick<LocalKeyword, 'id' | 'keyword'> & { profile_id: string }>> {
  const { data, error } = await keywords()
    .select('id, profile_id, keyword')
    .in('profile_id', [...profileIds])
    .eq('tracked', true)
    .order('keyword')
    .overrideTypes<Array<{ id: string; profile_id: string; keyword: string }>, { merge: false }>()
  if (error) fail('mots-clés illisibles', error.message)
  return data ?? []
}

const MAX_MEASURES = 3_000

/** The measures of these keywords since a day, by keyword. */
export async function measuresOf(keywordIds: readonly string[], since: string): Promise<Map<string, Measured[]>> {
  const byKeyword = new Map<string, Measured[]>(keywordIds.map((id) => [id, []]))
  if (keywordIds.length === 0) return byKeyword
  const rows = await readPaged<Measured & { keyword_id: string }>(MAX_MEASURES, 'places sur Maps', (from, to) =>
    createServiceClient()
      .from('local_rankings')
      .select('keyword_id, measured_on, outcome, rank, results_read, leaders')
      .in('keyword_id', [...keywordIds])
      .gte('measured_on', since)
      .order('measured_on', { ascending: false })
      .order('keyword_id')
      .range(from, to)
      .overrideTypes<Array<Measured & { keyword_id: string }>, { merge: false }>()
  )
  for (const { keyword_id: id, ...measured } of rows) byKeyword.get(id)?.push(measured)
  return byKeyword
}

/** Proposals replace the earlier ones nobody follows; what is followed stays. */
export async function storeProposals(profileId: string, proposals: readonly Proposal[]): Promise<void> {
  const { error } = await createServiceClient().rpc('local_store_keywords', {
    p_profile: profileId,
    p_keywords: proposals.map(({ keyword, service }) => ({ keyword, keyword_key: normalizeKeyword(keyword), service, source: 'tool' })),
  })
  if (error) fail('propositions non enregistrées', error.message)
}

/** The whole choice at once: the ticked ones, and those typed by the owner. `too_many` is the base's answer, counted under a lock. */
export async function followKeywords(profileId: string, ids: readonly string[], typed: readonly string[]): Promise<'too_many' | null> {
  const added = new Map(typed.map((keyword) => [normalizeKeyword(keyword), keyword]))
  let addedIds: string[] = []
  if (added.size > 0) {
    const rows = [...added].map(([key, keyword]) => ({ profile_id: profileId, keyword, keyword_key: key, source: 'owner' }))
    const { error } = await keywords().upsert(rows, { onConflict: 'profile_id,keyword_key', ignoreDuplicates: true })
    if (error) fail('mot-clé non ajouté', error.message)
    const { data, error: unread } = await keywords().select('id').eq('profile_id', profileId).in('keyword_key', [...added.keys()]).overrideTypes<Array<{ id: string }>, { merge: false }>()
    if (unread) fail('mot-clé non relu', unread.message)
    addedIds = (data ?? []).map(({ id }) => id)
  }
  const { error } = await createServiceClient().rpc('local_track_keywords', { p_profile: profileId, p_keywords: [...new Set([...ids, ...addedIds])] })
  if (error?.code === '23514') return 'too_many'
  if (error) fail('choix non enregistré', error.message)
  return null
}

/** Another town: its centre is asked to Maps again at the next measure. */
export const saveArea = (profileId: string, area: string): Promise<void> => update(profileId, { search_area: area, search_lat: null, search_lng: null })
