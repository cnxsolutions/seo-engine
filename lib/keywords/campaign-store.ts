// ─────────────────────────────────────────────────────────────────────────────
// A campaign's keyword research in the database (migrations 042 to 044)
// SEO Engine - Supabase adapter of lib/keywords/campaign-research.ts and of the
// « Mots-clés » screen.
// ─────────────────────────────────────────────────────────────────────────────
//
// Service key, server side, named columns. Like store.ts, every read a decision
// depends on THROWS: « another campaign holds nothing » must never be what an
// unreadable table looks like (R3).

import type { GscRawRow, PublishedGeneration } from '@/lib/google/performance'
import { supabaseIndexRequestStore } from '@/lib/indexing/request-store'
import { readPaged } from '@/lib/leads/paged'
import { createServiceClient } from '@/lib/supabase'
import { KEYWORD_METRICS_TTL_DAYS, PLANNER_LANGUAGE, PLANNER_ZONE, type Competition, type PlannerOutcome } from '@/src/core/domain/keywords/planner'
import { queuePlaces, type QueuePlace } from '@/src/core/domain/keywords/queue'
import type { ScoreParts, SearchIntent, VolumeSource } from '@/src/core/domain/keywords/score'
import type { DiscardReason } from '@/src/core/domain/keywords/selection'
import type { KeywordOrigin, ResearchSeed, ReusableRun } from '@/src/core/domain/keywords/seeds'
import type { PlannableSubject } from '@/lib/planning/subject-queue'
import { pendingRunIds, type KeywordRunStatus } from './store'
import type { DecidedSubject, ResearchPayload, ResearchSummary } from './subjects'

export type ResearchStatus = 'searching' | 'building' | 'built' | 'failed'
export type SubjectStatus = 'proposed' | 'validated' | 'planned' | 'published' | 'covered' | 'discarded'
export type SubjectDecision = Extract<SubjectStatus, 'proposed' | 'validated' | 'discarded'>

export interface CampaignResearch {
  id: string
  campaign_id: string
  site_id: string
  seeds: ResearchSeed[]
  run_ids: string[]
  status: ResearchStatus
  detail: string | null
  subjects_count: number | null
  keywords_count: number | null
  summary: Partial<ResearchSummary>
  requested_at: string
  built_at: string | null
}

export interface ResearchRun {
  id: string
  status: KeywordRunStatus
  /** On a search still waiting: the outcome of its first try. */
  outcome: PlannerOutcome | null
  detail: string | null
  /** What Google Ads was asked. */
  seeds: string[]
  /** What it answered; nothing for a search without an answer. */
  keywords: string[]
  finished_at: string | null
}

export interface StoredSubject {
  id: string
  main_keyword: string
  intent: SearchIntent
  parent_id: string | null
  volume_low: number | null
  volume_high: number | null
  volume_source: VolumeSource | null
  competition: Competition | null
  bid_high: number | null
  score: number
  score_parts: ScoreParts
  status: SubjectStatus
  covered_by: string | null
  coverage_evidence: string[]
}

export interface StoredKeyword {
  keyword: string
  origin: KeywordOrigin
  subject_id: string | null
  /** For a discarded keyword: the exclusion it met, the campaign that holds it. */
  detail: string | null
  volume_low: number | null
  volume_high: number | null
  volume_source: VolumeSource | null
}

const RESEARCH_COLUMNS =
  'id, campaign_id, site_id, seeds, run_ids, status, detail, subjects_count, keywords_count, summary, requested_at, built_at'
const SUBJECT_COLUMNS =
  'id, main_keyword, intent, parent_id, volume_low, volume_high, volume_source, competition, bid_high, score, score_parts, status, covered_by, coverage_evidence'
const KEYWORD_COLUMNS = 'keyword, origin, subject_id, detail, volume_low, volume_high, volume_source'

const DAY_MS = 86_400_000
/** Families × rewordings of one research, with room: a bound, not a page. */
const MAX_CAMPAIGN_ROWS = 5_000

const UNIQUE_VIOLATION = '23505'
const OBJECT_IN_USE = '55006'

function fail(what: string, message: string): never {
  throw new Error(`mots-cles de campagne : ${what} (${message})`)
}

/** The research is being turned into subjects: a decision taken now would be overwritten. */
export class BuildInProgressError extends Error {}

// ─── A research and its searches ─────────────────────────────────────────────

/** The port the orchestration depends on; the Supabase implementation is below. */
export interface CampaignResearchStore {
  hasActiveResearch(campaignId: string): Promise<boolean>
  /** Searches of the last 30 days, made or waiting: what a seed is read from instead of being asked again. */
  reusableRuns(now: Date): Promise<ReusableRun[]>
  /**
   * A research and the searches it asks for, in one transaction: `ask` joins
   * the queue, in order. Null when the campaign already has one under way.
   */
  startResearch(input: { campaignId: string; siteId: string; seeds: ResearchSeed[]; reuse: string[]; ask: string[][] }): Promise<string | null>
  /** Active campaigns whose last research was asked before `before`, the oldest first. One never researched is not among them. */
  campaignsToRefresh(before: Date): Promise<string[]>
  searchingResearches(): Promise<CampaignResearch[]>
  runsOf(ids: readonly string[]): Promise<ResearchRun[]>
  /** False when another pass took it. */
  claimBuilding(id: string, now: Date): Promise<boolean>
  note(id: string, detail: string | null): Promise<void>
  failResearch(id: string, detail: string): Promise<void>
  /** Builds cut by a restart. */
  failStaleBuilds(before: Date, detail: string): Promise<number>
  openRequests(siteId: string, campaignId: string): Promise<Array<{ keyword: string; city: string | null }>>
  decidedSubjects(campaignId: string): Promise<DecidedSubject[]>
  /** R3: what the other campaigns of the site keep, and under which name. */
  keptElsewhere(siteId: string, campaignId: string): Promise<Array<{ keyword: string; campaign: string }>>
  save(researchId: string, payload: ResearchPayload): Promise<{ subjects: number; keywords: number }>
}

export const supabaseCampaignResearchStore: CampaignResearchStore = {
  async hasActiveResearch(campaignId) {
    const { count, error } = await createServiceClient()
      .from('keyword_researches')
      .select('id', { count: 'exact', head: true })
      .eq('campaign_id', campaignId)
      .in('status', ['searching', 'building'])
    if (error) fail('recherche en cours illisible', error.message)
    return (count ?? 0) > 0
  },

  async reusableRuns(now) {
    const since = new Date(now.getTime() - KEYWORD_METRICS_TTL_DAYS * DAY_MS).toISOString()
    const { data, error } = await createServiceClient()
      .from('keyword_research_runs')
      .select('id, seeds')
      .eq('zone', PLANNER_ZONE)
      .eq('language', PLANNER_LANGUAGE)
      .in('status', ['done', 'pending', 'running'])
      .gte('requested_at', since)
      .order('requested_at', { ascending: false })
      .limit(200)
    if (error) fail('passages illisibles', error.message)
    return (data ?? []) as ReusableRun[]
  },

  async startResearch({ campaignId, siteId, seeds, reuse, ask }) {
    const { data, error } = await createServiceClient().rpc('keyword_start_research', {
      p_campaign_id: campaignId,
      p_site_id: siteId,
      p_seeds: seeds,
      p_reuse: reuse,
      p_ask: ask,
      p_zone: PLANNER_ZONE,
      p_language: PLANNER_LANGUAGE,
    })
    if (error?.code === UNIQUE_VIOLATION) return null
    if (error) fail('création refusée', error.message)
    return data as string
  },

  async campaignsToRefresh(before) {
    type Row = { id: string; researches: Array<{ requested_at: string }> }
    const { data, error } = await createServiceClient()
      .from('campaigns')
      .select('id, researches:keyword_researches(requested_at)')
      .eq('is_active', true)
      .order('requested_at', { referencedTable: 'researches', ascending: false })
      .limit(1, { referencedTable: 'researches' })
      .order('id')
      .limit(1000)
      .overrideTypes<Row[], { merge: false }>()
    if (error) fail('campagnes à relire illisibles', error.message)
    return (data ?? [])
      .flatMap(({ id, researches: [last] }) => (last && new Date(last.requested_at) < before ? [{ id, askedAt: last.requested_at }] : []))
      .sort((a, b) => a.askedAt.localeCompare(b.askedAt))
      .map(({ id }) => id)
  },

  async searchingResearches() {
    const { data, error } = await createServiceClient()
      .from('keyword_researches')
      .select(RESEARCH_COLUMNS)
      .eq('status', 'searching')
      .order('requested_at', { ascending: true })
      .limit(50)
    if (error) fail('recherches en attente illisibles', error.message)
    return (data ?? []) as unknown as CampaignResearch[]
  },

  async runsOf(ids) {
    if (ids.length === 0) return []
    const { data, error } = await createServiceClient()
      .from('keyword_research_runs')
      .select('id, status, outcome, detail, seeds, keywords, finished_at')
      .in('id', [...ids])
    if (error) fail('passages illisibles', error.message)
    return (data ?? []) as ResearchRun[]
  },

  async claimBuilding(id, now) {
    const { data, error } = await createServiceClient()
      .from('keyword_researches')
      .update({ status: 'building', building_at: now.toISOString() })
      .eq('id', id)
      .eq('status', 'searching')
      .select('id')
      .maybeSingle()
    if (error) fail('réclamation refusée', error.message)
    return data !== null
  },

  async note(id, detail) {
    const { error } = await createServiceClient().from('keyword_researches').update({ detail }).eq('id', id)
    if (error) fail('note refusée', error.message)
  },

  async failResearch(id, detail) {
    const { error } = await createServiceClient()
      .from('keyword_researches')
      .update({ status: 'failed', detail })
      .eq('id', id)
      .in('status', ['searching', 'building'])
    if (error) fail('échec non enregistré', error.message)
  },

  async failStaleBuilds(before, detail) {
    const { data, error } = await createServiceClient()
      .from('keyword_researches')
      .update({ status: 'failed', detail })
      .eq('status', 'building')
      .lt('building_at', before.toISOString())
      .select('id')
    if (error) fail('fermeture des rangements interrompus refusée', error.message)
    return data?.length ?? 0
  },

  async openRequests(siteId, campaignId) {
    const { data, error } = await createServiceClient()
      .from('keyword_requests')
      .select('keyword, city, campaign_id')
      .eq('site_id', siteId)
      .in('status', ['received', 'review', 'deferred', 'scheduled'])
      .or(`campaign_id.is.null,campaign_id.eq.${campaignId}`)
      .order('created_at', { ascending: true })
      .limit(50)
    if (error) fail('demandes des clients illisibles', error.message)
    return (data ?? []) as Array<{ keyword: string; city: string | null }>
  },

  async decidedSubjects(campaignId) {
    const { data, error } = await createServiceClient()
      .from('keyword_subjects')
      .select('id, main_keyword, main_keyword_normalized')
      .eq('campaign_id', campaignId)
      .or('status.in.(validated,planned,published,discarded),merged.is.true')
      .order('id')
      .limit(1000)
    if (error) fail('sujets tranchés illisibles', error.message)
    const subjects = (data ?? []) as Array<{ id: string; main_keyword: string; main_keyword_normalized: string }>
    if (subjects.length === 0) return []

    const rows = await readPaged<{ subject_id: string; keyword_normalized: string }>(MAX_CAMPAIGN_ROWS, 'mots-clés des sujets', (from, to) =>
      createServiceClient()
        .from('campaign_keywords')
        .select('subject_id, keyword_normalized')
        .eq('campaign_id', campaignId)
        .not('subject_id', 'is', null)
        .order('id')
        .range(from, to)
    )
    const keywords = new Map<string, string[]>()
    for (const row of rows) keywords.set(row.subject_id, [...(keywords.get(row.subject_id) ?? []), row.keyword_normalized])
    return subjects.map((subject) => ({
      mainKeyword: subject.main_keyword,
      key: subject.main_keyword_normalized,
      keywords: [subject.main_keyword_normalized, ...(keywords.get(subject.id) ?? [])],
    }))
  },

  async keptElsewhere(siteId, campaignId) {
    const rows = await readPaged<{ keyword: string; campaign: { name: string } | null }>(MAX_CAMPAIGN_ROWS, 'mots-clés des autres campagnes', (from, to) =>
      createServiceClient()
        .from('campaign_keywords')
        .select('keyword, campaign:campaigns(name)')
        .eq('site_id', siteId)
        .neq('campaign_id', campaignId)
        .eq('status', 'kept')
        .order('id')
        .range(from, to)
        .overrideTypes<Array<{ keyword: string; campaign: { name: string } | null }>, { merge: false }>()
    )
    return rows.map((row) => ({ keyword: row.keyword, campaign: row.campaign?.name ?? 'une autre campagne' }))
  },

  async save(researchId, payload) {
    const { data, error } = await createServiceClient().rpc('keyword_store_research', { p_research_id: researchId, p_payload: payload })
    if (error) fail('sujets non enregistrés', error.message)
    const [row] = (data ?? []) as Array<{ subjects_written: number; keywords_written: number }>
    return { subjects: row?.subjects_written ?? 0, keywords: row?.keywords_written ?? 0 }
  },
}

// ─── What the « Mots-clés » screen reads and does (MOT-8) ────────────────────

/** The last one asked for, or the last one that got to `status`. */
export async function latestResearch(campaignId: string, status?: ResearchStatus): Promise<CampaignResearch | null> {
  const ofCampaign = createServiceClient().from('keyword_researches').select(RESEARCH_COLUMNS).eq('campaign_id', campaignId)
  const { data, error } = await (status ? ofCampaign.eq('status', status) : ofCampaign)
    .order('requested_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) fail('recherche illisible', error.message)
  return data as unknown as CampaignResearch | null
}

/** Best score first. A research studies 300 searches at most: the list is bounded by construction, and here. */
export async function listSubjects(campaignId: string): Promise<StoredSubject[]> {
  const { data, error } = await createServiceClient()
    .from('keyword_subjects')
    .select(SUBJECT_COLUMNS)
    .eq('campaign_id', campaignId)
    .order('score', { ascending: false })
    .order('main_keyword_normalized', { ascending: true })
    .limit(1000)
  if (error) fail('sujets illisibles', error.message)
  return ((data ?? []) as unknown as StoredSubject[]).map((row) => ({ ...row, bid_high: row.bid_high === null ? null : Number(row.bid_high) }))
}

/** The keywords of every subject, most searched first. */
export async function listSubjectKeywords(campaignId: string): Promise<StoredKeyword[]> {
  return readPaged<StoredKeyword>(MAX_CAMPAIGN_ROWS, 'mots-clés des sujets', (from, to) =>
    createServiceClient()
      .from('campaign_keywords')
      .select(KEYWORD_COLUMNS)
      .eq('campaign_id', campaignId)
      .not('subject_id', 'is', null)
      .order('volume_high', { ascending: false, nullsFirst: false })
      .order('id')
      .range(from, to)
      .overrideTypes<StoredKeyword[], { merge: false }>()
  )
}

export const DISCARDED_PAGE_SIZE = 100

/** What the research set aside for one reason, a page at a time: a broad trade leaves a thousand. */
export async function listDiscardedKeywords(campaignId: string, reason: DiscardReason, offset: number): Promise<StoredKeyword[]> {
  const { data, error } = await createServiceClient()
    .from('campaign_keywords')
    .select(KEYWORD_COLUMNS)
    .eq('campaign_id', campaignId)
    .eq('status', 'discarded')
    .eq('reason', reason)
    .is('subject_id', null)
    .order('volume_high', { ascending: false, nullsFirst: false })
    .order('id')
    .range(offset, offset + DISCARDED_PAGE_SIZE - 1)
    .overrideTypes<StoredKeyword[], { merge: false }>()
  if (error) fail('mots-clés écartés illisibles', error.message)
  return data ?? []
}

/** The searches a research waits for, or was made from. */
export interface SearchProgress {
  total: number
  waiting: number
  /** Among the waiting ones: left without an answer once, asked again at the next pass. */
  retrying: number
  /** Given up: only the operator asks for them again. */
  failed: number
  /** While some are waiting. */
  place: QueuePlace | null
  /** Google wants someone to sign in again: no search goes before that. */
  stopped: boolean
}

export interface KeywordBoard {
  research: CampaignResearch | null
  /** The research the subjects and the discarded keywords come from: not the one under way, nor one that failed. */
  built: Pick<CampaignResearch, 'id' | 'summary'> | null
  searches: SearchProgress
  subjects: StoredSubject[]
  keywords: StoredKeyword[]
}

const isWaiting = (run: ResearchRun) => run.status === 'pending' || run.status === 'running'

type Queue = { places: Map<string, QueuePlace>; stopped: boolean }

/** Every campaign's place, and whether the queue moves at all. */
async function readQueue(now: Date): Promise<Queue> {
  const [researches, pending, session] = await Promise.all([
    supabaseCampaignResearchStore.searchingResearches(),
    pendingRunIds(),
    supabaseIndexRequestStore.session(),
  ])
  return { places: queuePlaces(researches, pending, now), stopped: session.status !== 'ok' }
}

function searchProgress(research: Pick<CampaignResearch, 'id' | 'run_ids'> | null, runs: readonly ResearchRun[], queue: Queue | null): SearchProgress {
  const own = runs.filter((run) => research?.run_ids.includes(run.id))
  const waiting = own.filter(isWaiting)
  return {
    total: research?.run_ids.length ?? 0,
    waiting: waiting.length,
    retrying: waiting.filter((run) => run.outcome === 'failed').length,
    failed: own.filter((run) => run.status === 'failed').length,
    place: (waiting.length > 0 && research && queue?.places.get(research.id)) || null,
    stopped: waiting.length > 0 && Boolean(queue?.stopped),
  }
}

/** Everything the screen shows at once; the discarded keywords come on demand. */
export async function readKeywordBoard(campaignId: string): Promise<KeywordBoard> {
  const [research, built, subjects, keywords] = await Promise.all([
    latestResearch(campaignId),
    latestResearch(campaignId, 'built'),
    listSubjects(campaignId),
    listSubjectKeywords(campaignId),
  ])
  const [runs, queue] = await Promise.all([
    research ? supabaseCampaignResearchStore.runsOf(research.run_ids) : [],
    research?.status === 'searching' ? readQueue(new Date()) : null,
  ])
  return {
    research,
    built: built && { id: built.id, summary: built.summary },
    searches: searchProgress(research, runs, queue),
    subjects,
    keywords,
  }
}

/**
 * Puts the searches given up back in the queue, at their place. Only while the
 * research still waits for others: once it is built, or failed, a new research
 * asks for them and reads the rest back.
 */
export async function retryFailedSearches(campaignId: string): Promise<number> {
  const research = await latestResearch(campaignId)
  if (research?.status !== 'searching') return 0
  const { data, error } = await createServiceClient()
    .from('keyword_research_runs')
    .update({ status: 'pending', outcome: null, detail: null, finished_at: null })
    .in('id', research.run_ids)
    .eq('status', 'failed')
    .select('id')
  if (error) fail('relance refusée', error.message)
  return data?.length ?? 0
}

/** Searches whose answers a list of subjects lacks, or will lack. */
export interface LackingSearches {
  /** `late`: answered since, after the list was made. */
  state: 'unanswered' | 'late'
  /** What was asked. */
  seeds: string[]
  run_ids: string[]
}

/** What only the operator can get back: a search still waiting will be in the list by itself, or say so once answered. */
export function lackingSearches(
  research: Pick<CampaignResearch, 'status' | 'run_ids' | 'built_at'> | null,
  runs: readonly ResearchRun[]
): LackingSearches | null {
  if (research?.status !== 'searching' && research?.status !== 'built') return null
  const own = runs.filter((run) => research.run_ids.includes(run.id))
  const { built_at: builtAt } = research
  const of = (state: LackingSearches['state'], lacking: readonly ResearchRun[]): LackingSearches | null =>
    lacking.length > 0 ? { state, seeds: lacking.flatMap((run) => run.seeds), run_ids: lacking.map((run) => run.id) } : null

  const unanswered = of('unanswered', own.filter((run) => run.status === 'failed'))
  if (!builtAt || unanswered) return unanswered
  if (own.some(isWaiting)) return null
  return of('late', own.filter((run) => run.status === 'done' && run.finished_at !== null && Date.parse(run.finished_at) > Date.parse(builtAt)))
}

/** Where a campaign stands in the choice of its subjects: a line of the home page and of the site's « Mots-clés » tab. */
export interface CampaignKeywords {
  id: string
  name: string
  site: { id: string; name: string }
  active: boolean
  offerValidated: boolean
  research: Pick<CampaignResearch, 'status' | 'detail' | 'summary' | 'subjects_count'> | null
  searches: KeywordBoard['searches']
  lacking: LackingSearches | null
  /** How many subjects each view of the campaign's screen holds; `planned` are the validated ones that have their page planned. */
  subjects: { proposed: number; validated: number; planned: number; published: number }
}

/** The campaigns of a site, or of every site, the newest first; their subjects are counted by the database. */
export async function readCampaignKeywords(siteId: string | null): Promise<CampaignKeywords[]> {
  type Count = Array<{ count: number }>
  type Row = {
    id: string
    name: string
    is_active: boolean
    site: { id: string; name: string }
    offer: { validated_at: string | null } | null
    researches: Array<Pick<CampaignResearch, 'id' | 'status' | 'detail' | 'summary' | 'subjects_count' | 'run_ids' | 'built_at'>>
    proposed: Count
    validated: Count
    planned: Count
    published: Count
  }
  let query = createServiceClient()
    .from('campaigns')
    .select(
      `id, name, is_active,
       site:sites!inner(id, name),
       offer:offer_profiles(validated_at),
       researches:keyword_researches(id, status, detail, summary, subjects_count, run_ids, built_at),
       proposed:keyword_subjects(count), validated:keyword_subjects(count), planned:keyword_subjects(count), published:keyword_subjects(count)`
    )
    .eq('proposed.status', 'proposed')
    .in('validated.status', ['validated', 'planned'])
    .eq('planned.status', 'planned')
    .eq('published.status', 'published')
    .order('requested_at', { referencedTable: 'researches', ascending: false })
    .limit(1, { referencedTable: 'researches' })
    .order('created_at', { ascending: false })
  if (siteId) query = query.eq('site_id', siteId)
  const { data, error } = await query.overrideTypes<Row[], { merge: false }>()
  if (error) fail('campagnes illisibles', error.message)

  const rows = data ?? []
  const searches = rows.flatMap(({ researches: [last] }) => (last?.status === 'searching' || last?.status === 'built' ? last.run_ids : []))
  const [runs, queue] = await Promise.all([
    supabaseCampaignResearchStore.runsOf([...new Set(searches)]),
    rows.some(({ researches: [last] }) => last?.status === 'searching') ? readQueue(new Date()) : null,
  ])
  const counted = (rowsOf: Count) => rowsOf[0]?.count ?? 0
  return rows.map(({ researches: [last], ...row }) => ({
    id: row.id,
    name: row.name,
    site: row.site,
    active: row.is_active,
    offerValidated: Boolean(row.offer?.validated_at),
    research: last ? { status: last.status, detail: last.detail, summary: last.summary, subjects_count: last.subjects_count } : null,
    searches: searchProgress(last ?? null, runs, queue),
    lacking: lackingSearches(last ?? null, runs),
    subjects: { proposed: counted(row.proposed), validated: counted(row.validated), planned: counted(row.planned), published: counted(row.published) },
  }))
}

/** The subjects actually changed: one at the plan, published, covered or held by another campaign is not. */
export async function decideSubjects(campaignId: string, ids: readonly string[], decision: SubjectDecision): Promise<string[]> {
  const { data, error } = await createServiceClient().rpc('keyword_decide_subjects', {
    p_campaign_id: campaignId,
    p_subject_ids: [...ids],
    p_decision: decision,
  })
  if (error?.code === OBJECT_IN_USE) throw new BuildInProgressError()
  if (error) fail('décision refusée', error.message)
  return (data ?? []) as string[]
}

/** How many subjects were absorbed into `target`. */
export async function mergeSubjects(campaignId: string, target: string, sources: readonly string[]): Promise<number> {
  const { data, error } = await createServiceClient().rpc('keyword_merge_subjects', {
    p_campaign_id: campaignId,
    p_target: target,
    p_sources: [...sources],
  })
  if (error?.code === OBJECT_IN_USE) throw new BuildInProgressError()
  if (error) fail('fusion refusée', error.message)
  return Number(data ?? 0)
}

// ─── What the calendar takes (M5, migration 047) ─────────────────────────────

/**
 * The subjects a page can be planned on, best first.
 *
 * With `atCycleStart`, those of the slots a starting cycle replaces too: the
 * ones nobody produced and the ones that failed go back to the queue the moment
 * its slots are installed (install_plan_slots).
 */
export async function plannableSubjects(campaignId: string, { atCycleStart }: { atCycleStart: boolean }): Promise<PlannableSubject[]> {
  type Row = StoredSubject & { slots: Array<{ status: string }> }
  const { data, error } = await createServiceClient()
    .from('keyword_subjects')
    .select('id, main_keyword, intent, volume_low, volume_high, volume_source, score, status, slots:editorial_calendar(status)')
    .eq('campaign_id', campaignId)
    .in('status', ['proposed', 'validated', 'planned'])
    .order('score', { ascending: false })
    .order('main_keyword_normalized', { ascending: true })
    .limit(1000)
    .overrideTypes<Row[], { merge: false }>()
  if (error) fail('sujets illisibles', error.message)

  const replaced = (row: Row) =>
    atCycleStart && row.slots.every(({ status }) => status === 'planned' || status === 'failed' || status === 'skipped')
  const rows = (data ?? []).filter((row) => row.status !== 'planned' || replaced(row))
  if (rows.length === 0) return []

  const variants = new Map<string, string[]>()
  for (const { subject_id: id, keyword } of await listSubjectKeywords(campaignId)) {
    if (id) variants.set(id, [...(variants.get(id) ?? []), keyword])
  }
  return rows.map((row) => ({
    id: row.id,
    main_keyword: row.main_keyword,
    intent: row.intent,
    volume_low: row.volume_low,
    volume_high: row.volume_high,
    volume_source: row.volume_source,
    score: row.score,
    variants: (variants.get(row.id) ?? []).filter((keyword) => keyword !== row.main_keyword),
    validated: row.status !== 'proposed',
  }))
}

export interface QueueCounts {
  /** Validated, waiting for a day of the calendar. */
  validated: number
  /** Waiting for the operator's decision. */
  proposed: number
  /** A research is under way: more subjects are coming. */
  researching: boolean
}

export async function countQueue(campaignId: string): Promise<QueueCounts> {
  const count = async (status: SubjectStatus) => {
    const { count: rows, error } = await createServiceClient()
      .from('keyword_subjects')
      .select('id', { count: 'exact', head: true })
      .eq('campaign_id', campaignId)
      .eq('status', status)
    if (error) fail('sujets illisibles', error.message)
    return rows ?? 0
  }
  const [validated, proposed, researching] = await Promise.all([
    count('validated'),
    count('proposed'),
    supabaseCampaignResearchStore.hasActiveResearch(campaignId),
  ])
  return { validated, proposed, researching }
}

/** A page of the site carries this subject: it leaves the queue, whichever campaign asks. False when it had already left. */
export async function coverSubject(campaignId: string, subjectId: string, path: string | null, evidence: readonly string[]): Promise<boolean> {
  const { data, error } = await createServiceClient().rpc('keyword_cover_subject', {
    p_campaign_id: campaignId,
    p_subject_id: subjectId,
    p_path: path,
    p_evidence: [...evidence],
  })
  if (error) fail('sujet couvert non enregistré', error.message)
  return data === true
}

// ─── What the subjects brought (M6, migration 048) ───────────────────────────

export type SubjectPage = PublishedGeneration & { subject_id: string }

/** The pages written from this campaign's subjects and online, the latest first. */
export async function publishedSubjectPages(campaignId: string, limit: number): Promise<SubjectPage[]> {
  const { data, error } = await createServiceClient()
    .from('generations')
    .select('id, subject_id, title, focus_keyword, published_url, published_at, updated_at')
    .eq('campaign_id', campaignId)
    .eq('status', 'published')
    .not('subject_id', 'is', null)
    .not('published_url', 'is', null)
    .order('published_at', { ascending: false, nullsFirst: false })
    .order('id')
    .limit(limit)
  if (error) fail('pages publiées illisibles', error.message)
  return (data ?? []) as SubjectPage[]
}

/** Sixty pages, half a year, a few searches a day each: a bound, not a page. */
const MAX_SEARCH_ROWS = 50_000

/** What Search Console reported on each of these pages since it went online. */
export async function searchesOfPages(generationIds: readonly string[]): Promise<Map<string, GscRawRow[]>> {
  const byPage = new Map<string, GscRawRow[]>()
  if (generationIds.length === 0) return byPage
  const rows = await readPaged<GscRawRow & { generation_id: string }>(MAX_SEARCH_ROWS, 'mesures des pages', (from, to) =>
    createServiceClient()
      .from('engine_page_searches')
      .select('generation_id, date, page_url, query, clicks, impressions, position')
      .in('generation_id', [...generationIds])
      .order('id')
      .range(from, to)
  )
  for (const row of rows) {
    const known = byPage.get(row.generation_id)
    if (known) known.push(row)
    else byPage.set(row.generation_id, [row])
  }
  return byPage
}

/** The pages of one method: born from a validated subject, or not. */
export interface MethodFigures {
  written: number
  published: number
  refused: number
  failed: number
  /** Online for thirty days of data at least; the three below are read on those thirty days. */
  measured: number
  shown: number
  impressions: number
  clicks: number
}

export interface MethodReport {
  before: MethodFigures
  after: MethodFigures
}

/** MES-4: every page the engine wrote, all sites together, before and since the validated subjects. */
export async function readMethodReport(): Promise<MethodReport> {
  const { data, error } = await createServiceClient().rpc('page_method_report')
  if (error) fail('avant / après illisible', error.message)
  const rows = (data ?? []) as Array<MethodFigures & { from_subject: boolean }>
  const before = rows.find((row) => !row.from_subject)
  const after = rows.find((row) => row.from_subject)
  if (!before || !after) fail('avant / après illisible', 'lignes manquantes')
  return { before, after }
}
