import { NEW_PAGE_TYPE, type Campaign, type PageType, type PlanItemBrief, type ScheduleFrequency, type EditorialSlot } from '@/lib/types'
import { createServiceClient } from '@/lib/supabase'
import { SITE_SAFE_COLUMNS, type SafeCampaign } from '@/lib/db'

/** A slot whose embedded campaign carries no site credentials. */
type SafeEditorialSlot = Omit<EditorialSlot, 'campaign'> & { campaign?: SafeCampaign }

/** Fallback publishing time when a campaign never set `schedule_time`. */
const DEFAULT_SCHEDULE_TIME = '09:00'

const FREQUENCY_DAYS: Record<ScheduleFrequency, number> = {
  manual: 0,
  daily: 1,
  every_2_days: 2,
  every_3_days: 3,
  weekly: 7,
  biweekly: 14,
  monthly: 30,
  custom: 0,
}

/** A cycle never plans more pages than that, however it is set. */
const MAX_CYCLE_PAGES = 60

/**
 * The days a cycle publishes on, `YYYY-MM-DD`, from `start` on: every
 * `schedule_frequency`, or the chosen weekdays of a custom one. Empty when the
 * campaign is manual, or its cycle shorter than its frequency. What each page
 * is about is not decided here (lib/planning/brief-plan.ts).
 */
export function calendarDays(
  campaign: Pick<Campaign, 'schedule_frequency' | 'schedule_days'>,
  start: Date,
  cycleDays: number
): string[] {
  const frequency = campaign.schedule_frequency || 'daily'
  if (frequency === 'manual') return []

  const weekdays = frequency === 'custom' ? campaign.schedule_days ?? [] : []
  const interval = FREQUENCY_DAYS[frequency] || 1
  const days: string[] = []
  // A cycle shorter than its frequency has no day: 14 days of « monthly » would publish at each renewal.
  for (let offset = 0; offset + interval <= cycleDays && days.length < MAX_CYCLE_PAGES; offset += interval) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset)
    if (weekdays.length === 0 || weekdays.includes(day.getDay())) days.push(formatLocalDate(day))
  }
  return days
}

const DEFAULT_CYCLE_DAYS = 14

/** How many days ahead a campaign plans its pages. */
export const cycleDaysOf = (campaign: Pick<Campaign, 'cycle_duration_days'>): number => campaign.cycle_duration_days || DEFAULT_CYCLE_DAYS

/** The days a plan written now would fill, from tomorrow on: what the « Sujets » screen announces is what the planner takes. */
export function writingDays(
  campaign: Pick<Campaign, 'schedule_frequency' | 'schedule_days' | 'cycle_duration_days'>,
  now: Date
): string[] {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return calendarDays(campaign, tomorrow, cycleDaysOf(campaign))
}

// ─── Local Calendar Dates ───────────────────────────────────────────────────────
//
// Every date in this pipeline is a *calendar* date, not an instant: the slots are
// built at local midnight, node-cron fires on local time, and the user picks a
// local `schedule_time`. `toISOString()` answers in UTC, so east of Greenwich it
// shifts a local-midnight date to the previous day and flips the scheduler's own
// "today" to tomorrow during the evening. In France that is a one-day error every
// evening — the exact window in which the daily slots were supposed to run.
// Both ends must therefore read the same local clock.

export function formatLocalDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function todayLocalDate(): string {
  return formatLocalDate(new Date())
}

/** Minutes since local midnight for a `HH:MM` or `HH:MM:SS` value. */
export function scheduleTimeToMinutes(scheduleTime?: string | null): number {
  const [hours, minutes] = (scheduleTime || DEFAULT_SCHEDULE_TIME).split(':').map(Number)
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0
  return Math.min(23, Math.max(0, hours)) * 60 + Math.min(59, Math.max(0, minutes))
}

export function minutesSinceLocalMidnight(date: Date): number {
  return date.getHours() * 60 + date.getMinutes()
}

/**
 * What a plan item asks for. Plans written before `action` existed are creations.
 */
export function planItemActionKind(item: Pick<PlanItemBrief, 'action'>): NonNullable<PlanItemBrief['action']>['kind'] {
  return item.action?.kind ?? 'create'
}

/** A slot as `install_plan_slots` (047) takes it. */
export interface PlanSlotInput {
  plan_item_id: string
  scheduled_date: string
  page_type: PageType
  target_keyword: string
  target_city: string
  subject_id: string | null
  client_request_id: string | null
}

/**
 * The calendar slots of a confirmed plan: its CREATIONS, and nothing else.
 *
 * The planner also writes 'skip' items (a page it could not give an address),
 * and plans written before 2026-10-17 carry 'refresh' items (an existing page
 * to update). The slot runner only knows how to create a page, so a slot made
 * from either became a NEW page: refused when its address was taken
 * (/taxi-troyes, the site's own hand-written page), a duplicate otherwise.
 */
export function slotsFromPlan(planItems: readonly PlanItemBrief[]): PlanSlotInput[] {
  return planItems
    .filter((item) => planItemActionKind(item) === 'create')
    .map((item) => ({
      plan_item_id: item.id,
      scheduled_date: item.scheduled_date,
      // A plan written before M2 still names a type: the slot is a page all the
      // same (décision 9 of docs/cadrage-mots-cles.md).
      page_type: NEW_PAGE_TYPE,
      target_keyword: item.target_keyword,
      target_city: item.target_city,
      subject_id: item.subject_id ?? null,
      client_request_id: item.client_request_id ?? null,
    }))
}

/**
 * The slots of a plan that starts replace the campaign's unproduced ones, in
 * one transaction (047). A slot whose subject is no longer free — covered,
 * discarded or taken since the plan was written — is left out. Returns the plan
 * items that got theirs.
 */
export async function installPlanSlots(campaignId: string, slots: readonly PlanSlotInput[]): Promise<Set<string>> {
  const { data, error } = await createServiceClient().rpc('install_plan_slots', { p_campaign_id: campaignId, p_slots: [...slots] })
  if (error) throw new Error(error.message)
  return new Set((data ?? []) as string[])
}

/**
 * The calendar as the dashboard reads it.
 *
 * The embedded site is PROJECTED, unlike `listDueEditorialSlots()` below: this
 * is the query behind `GET /api/calendar`, whose result is serialised to the
 * browser as-is. An unqualified `site:sites(*)` here shipped every campaign's
 * WordPress application password and GitHub token in the calendar payload —
 * the same leak `lib/db.ts` closed on the sites and campaigns routes, reopened
 * one join deeper.
 *
 * Nothing on this path publishes, so nothing on it needs the secrets.
 */
export async function listEditorialSlots(campaignId?: string, fromDate?: string, toDate?: string) {
  const supabase = createServiceClient()
  let query = supabase
    .from('editorial_calendar')
    .select(`*, campaign:campaigns(*, site:sites(${SITE_SAFE_COLUMNS}))`)

  if (campaignId) query = query.eq('campaign_id', campaignId)
  if (fromDate) query = query.gte('scheduled_date', fromDate)
  if (toDate) query = query.lte('scheduled_date', toDate)

  const { data, error } = await query.order('scheduled_date', { ascending: true })
  if (error) throw new Error(error.message)
  return data as SafeEditorialSlot[]
}

export async function updateEditorialSlot(id: string, values: Partial<EditorialSlot>) {
  const supabase = createServiceClient()
  const { error } = await supabase
    .from('editorial_calendar')
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

// ─── Due Slots ──────────────────────────────────────────────────────────────────

export interface DueEditorialSlots {
  /** Oldest-first, capped at the caller's limit. */
  slots: EditorialSlot[]
  /** How many slots are due in total, ignoring the cap — what the cap hides. */
  totalDue: number
}

/**
 * Slots waiting to run, oldest first and hard-capped.
 *
 * Filtering server-side matters after an outage: the scheduler must not load a
 * three-week backlog into memory only to run a handful of it, and it must run
 * the oldest slots first so the backlog drains in editorial order.
 */
export async function listDueEditorialSlots(uptoDate: string, limit: number): Promise<DueEditorialSlots> {
  const supabase = createServiceClient()
  // Inner join + `is_active`: deactivating a campaign has to stop its calendar.
  // Without the filter it stopped only the plan-less campaign job, and the
  // slots of a "paused" campaign kept generating and publishing.
  const { data, error, count } = await supabase
    .from('editorial_calendar')
    .select('*, campaign:campaigns!inner(*, site:sites(*))', { count: 'exact' })
    .eq('campaign.is_active', true)
    .eq('status', 'planned')
    .lte('scheduled_date', uptoDate)
    .order('scheduled_date', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(limit)

  if (error) throw new Error(error.message)
  return { slots: (data ?? []) as EditorialSlot[], totalDue: count ?? (data?.length ?? 0) }
}

// ─── Atomic Claims ──────────────────────────────────────────────────────────────
//
// These live here rather than in lib/db.ts only because that file is owned
// elsewhere; they are scheduler-internal data access.
//
// A read-then-write guard (`if (slot.status !== 'planned')`) proves nothing: the
// row it tests was read once, minutes earlier, and every retry re-tests the same
// stale copy. The claim below is a compare-and-swap — the database decides who
// owns the slot, and only one caller can win.

/**
 * Take ownership of a slot and count the attempt. Returns false when someone
 * else already has it (a concurrent tick, or a previous run still in flight):
 * that is a normal outcome, not an error.
 *
 * `attempt` is supplied by the caller rather than incremented in SQL because
 * supabase-js cannot express `attempt_count + 1`; the compare-and-swap on
 * `status` still guarantees a single writer, so the value cannot drift.
 */
export async function claimEditorialSlot(id: string, attempt: number): Promise<boolean> {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from('editorial_calendar')
    .update({
      status: 'generating',
      error_message: null,
      attempt_count: attempt,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('status', 'planned')
    .select('id')

  if (error) throw new Error(error.message)
  return (data?.length ?? 0) > 0
}

/**
 * Record why a slot could not be produced, so it stops being invisible. The
 * generation id is kept even on failure: it is the only way back to the partial
 * row and its own error message.
 */
export async function failEditorialSlot(id: string, message: string, generationId?: string): Promise<void> {
  const supabase = createServiceClient()
  const { error } = await supabase
    .from('editorial_calendar')
    .update({
      status: 'failed',
      error_message: message.slice(0, 2000),
      ...(generationId ? { generation_id: generationId } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

/**
 * Hand a slot back to the pool without marking it failed (nothing was produced).
 * `message` is kept so the reason for the extra attempt survives in the calendar.
 */
export async function releaseEditorialSlot(id: string, message?: string): Promise<void> {
  const supabase = createServiceClient()
  const { error } = await supabase
    .from('editorial_calendar')
    .update({
      status: 'planned',
      error_message: message ? message.slice(0, 2000) : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('status', 'generating')
  if (error) throw new Error(error.message)
}

export type RetrySlotOutcome = 'retried' | 'not_found' | 'not_failed' | 'not_a_page' | 'published'

/**
 * Give a failed page slot a new budget of attempts — the operator's « Relancer ».
 *
 * Asked on 01/12/2026, after a week of slots spent their three attempts on an
 * empty OpenAI account and stayed `failed` for good: nothing could bring them
 * back. The slot goes back to `planned`, so the next editorial tick takes it,
 * oldest first, whatever its date (listDueEditorialSlots).
 *
 * Refused for a slot whose page is online — running it again would publish a
 * second article on the same subject — and for a listing post, whose run
 * follows its own path (lib/gbp/posts/run.ts). The write is a compare-and-swap
 * on `failed`, like every move of `status`: a slot already picked back up by
 * someone else is left alone.
 */
export async function retryFailedSlot(id: string): Promise<RetrySlotOutcome> {
  const supabase = createServiceClient()

  const { data: slot, error } = await supabase
    .from('editorial_calendar')
    .select('id, status, artifact_kind, generation_id')
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!slot) return 'not_found'
  if (slot.status !== 'failed') return 'not_failed'
  if (slot.artifact_kind === 'gbp_post') return 'not_a_page'

  if (slot.generation_id) {
    const { data: generation, error: generationError } = await supabase
      .from('generations')
      .select('status, published_url')
      .eq('id', slot.generation_id)
      .maybeSingle()
    if (generationError) throw new Error(generationError.message)
    if (generation?.published_url || generation?.status === 'published') return 'published'
  }

  const { data, error: updateError } = await supabase
    .from('editorial_calendar')
    .update({
      status: 'planned',
      attempt_count: 0,
      error_message: null,
      // The failed run stays in `generations`, with its error; the slot stops
      // pointing at it, or the calendar would keep showing it in red.
      generation_id: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('status', 'failed')
    .select('id')
  if (updateError) throw new Error(updateError.message)
  return (data?.length ?? 0) > 0 ? 'retried' : 'not_failed'
}

export type ReplaceSlotSubjectOutcome = 'replaced' | 'plan_gone' | 'slot_moved' | 'keyword_taken'

export interface ReplaceSlotSubjectParams {
  planId: string
  slotId: string
  oldItemId: string
  newItem: PlanItemBrief
  /** 'failed' after a refusal, 'generating' when the check before writing saw the subject taken. */
  expectedStatus: 'failed' | 'generating'
  /** The generation the slot points at right now: the refused one, or none yet. */
  generationId: string | null
  note: string
}

/**
 * The slot takes a new subject, in the plan and the calendar at once (032):
 * back to `planned`, attempts at zero, for the next editorial tick. Refused —
 * not thrown — when the slot moved meanwhile (the operator's « Relancer »).
 */
export async function replaceSlotSubject(params: ReplaceSlotSubjectParams): Promise<ReplaceSlotSubjectOutcome> {
  const { data, error } = await createServiceClient().rpc('replace_slot_subject', {
    p_plan_id: params.planId,
    p_slot_id: params.slotId,
    p_old_item_id: params.oldItemId,
    p_new_item: params.newItem,
    p_expected_status: params.expectedStatus,
    p_generation_id: params.generationId,
    p_note: params.note,
  })
  if (error) throw new Error(error.message)
  return data === 'replaced' || data === 'plan_gone' || data === 'keyword_taken' ? data : 'slot_moved'
}

/**
 * Slots stuck in `generating` for longer than `staleMinutes`.
 *
 * A process that dies mid-generation leaves its slot there, and nothing ever
 * looks at `generating` again — the slot is lost for good. The threshold must
 * stay well above the editorial job's own timeout so a slow but live run is
 * never declared dead underneath itself.
 *
 * The rows are only listed, not repaired: the caller has to look at what the run
 * actually left behind before deciding, and re-running a slot whose page is
 * already online is how a duplicate article gets published.
 */
export async function listStaleGeneratingSlots(staleMinutes: number): Promise<EditorialSlot[]> {
  const supabase = createServiceClient()
  const cutoff = new Date(Date.now() - staleMinutes * 60 * 1000).toISOString()

  const { data, error } = await supabase
    .from('editorial_calendar')
    .select('*')
    .eq('status', 'generating')
    .lt('updated_at', cutoff)
    .order('scheduled_date', { ascending: true })

  if (error) throw new Error(error.message)
  return (data ?? []) as EditorialSlot[]
}

/**
 * Status of the generations a set of slots points at, keyed by generation id.
 *
 * Read with an explicit `in` rather than a PostgREST embed: the embed would need
 * a declared foreign key between editorial_calendar and generations, and the base
 * schema is not in this repository to guarantee one.
 */
export async function getGenerationOutcomes(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map()

  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from('generations')
    .select('id, status')
    .in('id', ids)

  if (error) throw new Error(error.message)

  const outcomes = new Map<string, string>()
  for (const row of (data ?? []) as { id: string; status: string }[]) {
    outcomes.set(row.id, row.status)
  }
  return outcomes
}

/**
 * Same compare-and-swap for the deferred publishing job: without it two ticks
 * (or two retry attempts) can both push the same generation, and WordPress
 * happily accepts the duplicate.
 */
/**
 * @param fromStatuses which statuses may be claimed. `generated` alone for the
 *   scheduler; the operator may also pick up a row the engine REFUSED, which
 *   otherwise had no way out of `failed` — no job reads that status, and the
 *   publication screen does not list it.
 */
export async function claimGenerationForPublishing(
  id: string,
  fromStatuses: string[] = ['generated']
): Promise<boolean> {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from('generations')
    .update({ status: 'publishing', updated_at: new Date().toISOString() })
    .eq('id', id)
    .in('status', fromStatuses)
    .select('id')

  if (error) throw new Error(error.message)
  return (data?.length ?? 0) > 0
}

/**
 * Generations stranded in `publishing`.
 *
 * `claimGenerationForPublishing` moves a row there and nothing moves it back on
 * a crash, a restart, or a throw outside the handler. `listPendingPublishGenerations`
 * only reads `generated`, so the row leaves every queue: the page may well be
 * online at the client, with no `published_url`, no `published_at`, no indexing,
 * and nothing that will ever look at it again.
 */
export async function listStalePublishingGenerations(minutes: number): Promise<Array<{ id: string; site_id: string | null; slug: string | null }>> {
  const supabase = createServiceClient()
  const threshold = new Date(Date.now() - minutes * 60_000).toISOString()

  const { data, error } = await supabase
    .from('generations')
    .select('id,site_id,slug')
    .eq('status', 'publishing')
    .lt('updated_at', threshold)
    .limit(50)

  if (error) throw new Error(error.message)
  return data ?? []
}
