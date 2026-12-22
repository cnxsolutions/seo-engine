// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — tracking, automatic segments, purge
// docs/cadrage-leads.md SUIV-1 to SUIV-3, RGPD-3, R5, R11 (P6)
// ─────────────────────────────────────────────────────────────────────────────
//
// Every figure comes from `lead_company_facts` (migration 039), counted in
// the database: the console never loads the companies themselves.
//
// A segment (activity × region) the operator switched to automatic validates
// its own ready e-mails at each sending pass — only those of prospects proved
// by their SIREN (R5): a mere hint still waits for the operator. Everything
// else of P5 holds: the caps, the pause, the switch, R1 right before sending.
// A segment that gets a complaint, or whose bounces pass 3 %, goes back to the
// operator at once (after a Brevo event) or at the next pass.

import { createServiceClient } from '@/lib/supabase'
import {
  canGoAutomatic,
  PROSPECT_STATUSES,
  PURGE_BATCH,
  purgeBefore,
  SEGMENT_WINDOW_DAYS,
  segmentTrouble,
  windowStart,
  type ActivityGroup,
  type Dimension,
  type ProspectStatus,
  type Region,
  type SegmentFigures,
  type SegmentTrouble,
} from '@/src/core/domain/leads/tracking'
import { validateMessage, type GestureOutcome } from './messages'

interface FiguresRow {
  companies: number
  with_email: number
  sent: number
  viewed: number
  replied: number
  clients: number
  complaints: number
  bounced: number
}

function toFigures(row: FiguresRow): SegmentFigures {
  return {
    companies: row.companies,
    withEmail: row.with_email,
    sent: row.sent,
    viewed: row.viewed,
    replied: row.replied,
    clients: row.clients,
    complaints: row.complaints,
    bounced: row.bounced,
  }
}

// ─── SUIV-1, SUIV-2: what happened to the companies ──────────────────────────

export async function readStatusCounts(since: string): Promise<Record<ProspectStatus, number>> {
  const { data, error } = await createServiceClient().rpc('lead_status_counts', { p_since: since })
  if (error) throw new Error(`statuts illisibles : ${error.message}`)
  const counts = Object.fromEntries(PROSPECT_STATUSES.map((status) => [status, 0])) as Record<ProspectStatus, number>
  for (const row of (data ?? []) as { status: ProspectStatus; total: number }[]) counts[row.status] = row.total
  return counts
}

export interface RateRow {
  key: string
  figures: SegmentFigures
}

export async function readRates(dimension: Dimension, since: string): Promise<RateRow[]> {
  const { data, error } = await createServiceClient().rpc('lead_rates', { p_dimension: dimension, p_since: since })
  if (error) throw new Error(`taux illisibles : ${error.message}`)
  return ((data ?? []) as (FiguresRow & { key: string })[]).map((row) => ({ key: row.key, figures: toFigures(row) }))
}

// ─── SUIV-3: the segments ────────────────────────────────────────────────────

export const SEGMENT_PAGE_SIZE = 20

export interface SegmentRow {
  activityGroup: ActivityGroup
  region: Region
  figures: SegmentFigures
  /** Automatic since then; null when the operator validates. */
  autoSince: string | null
  /** May go automatic on these figures. */
  eligible: boolean
  /** Why it must go back to the operator, when automatic. */
  trouble: SegmentTrouble | null
}

interface SegmentDbRow extends FiguresRow {
  activity_group: ActivityGroup
  region: Region
  auto_since: string | null
  total: number
}

async function segments(since: string, openOnly: boolean, offset: number, limit: number): Promise<{ rows: SegmentRow[]; total: number }> {
  const { data, error } = await createServiceClient().rpc('lead_segments', {
    p_since: since,
    p_open_only: openOnly,
    p_offset: offset,
    p_limit: limit,
  })
  if (error) throw new Error(`segments illisibles : ${error.message}`)
  const rows = (data ?? []) as SegmentDbRow[]
  return {
    rows: rows.map((row) => {
      const figures = toFigures(row)
      return {
        activityGroup: row.activity_group,
        region: row.region,
        figures,
        autoSince: row.auto_since,
        eligible: canGoAutomatic(figures),
        trouble: segmentTrouble(figures),
      }
    }),
    total: Number(rows[0]?.total ?? 0),
  }
}

/** The segments e-mails left from, automatic ones first; their figures over the last 90 days. */
export async function readSegments(page: number, now: Date = new Date()): Promise<{ rows: SegmentRow[]; lastPage: number }> {
  const { rows, total } = await segments(windowStart(now, SEGMENT_WINDOW_DAYS), false, (page - 1) * SEGMENT_PAGE_SIZE, SEGMENT_PAGE_SIZE)
  return { rows, lastPage: Math.max(1, Math.ceil(total / SEGMENT_PAGE_SIZE)) }
}

export type SegmentGesture = { kind: 'done' } | { kind: 'unchanged' } | { kind: 'not_eligible' }

const autoSegments = () => createServiceClient().from('lead_auto_segments')

/** SUIV-3: the operator lets a segment validate its own e-mails — only on figures that prove it. */
export async function startSegment(activityGroup: ActivityGroup, region: Region, now: Date = new Date()): Promise<SegmentGesture> {
  // A few hundred segments at most: one read, then the one asked for.
  const { rows } = await segments(windowStart(now, SEGMENT_WINDOW_DAYS), false, 0, 1000)
  const segment = rows.find((row) => row.activityGroup === activityGroup && row.region === region)
  if (segment?.autoSince) return { kind: 'unchanged' }
  if (!segment || !segment.eligible) return { kind: 'not_eligible' }
  const { error } = await autoSegments().insert({ activity_group: activityGroup, region, figures: segment.figures })
  // 23505: switched on meanwhile (lead_auto_segments_one_open).
  if (error?.code === '23505') return { kind: 'unchanged' }
  if (error) throw new Error(`segment non enregistré : ${error.message}`)
  return { kind: 'done' }
}

export type SegmentEnd = 'manual' | SegmentTrouble

/** Back to the operator. True when the segment was automatic. */
export async function stopSegment(
  activityGroup: ActivityGroup,
  region: Region,
  reason: SegmentEnd,
  figures: SegmentFigures | null = null,
): Promise<boolean> {
  const { data, error } = await autoSegments()
    .update({ ended_at: new Date().toISOString(), end_reason: reason, ...(figures ? { figures } : {}) })
    .eq('activity_group', activityGroup)
    .eq('region', region)
    .is('ended_at', null)
    .select('id')
  if (error) throw new Error(`segment non arrêté : ${error.message}`)
  return (data ?? []).length > 0
}

export interface GuardDeps {
  openSegments(): Promise<SegmentRow[]>
  stop(activityGroup: ActivityGroup, region: Region, reason: SegmentTrouble, figures: SegmentFigures): Promise<boolean>
}

const defaultGuardDeps: GuardDeps = {
  openSegments: async () => (await segments(windowStart(new Date(), SEGMENT_WINDOW_DAYS), true, 0, 1000)).rows,
  stop: stopSegment,
}

export interface StoppedSegment {
  activityGroup: ActivityGroup
  region: Region
  reason: SegmentTrouble
}

/** Sends back to the operator every automatic segment whose figures went wrong. */
export async function guardSegments(deps: GuardDeps = defaultGuardDeps): Promise<StoppedSegment[]> {
  const stopped: StoppedSegment[] = []
  for (const segment of await deps.openSegments()) {
    if (!segment.trouble) continue
    if (await deps.stop(segment.activityGroup, segment.region, segment.trouble, segment.figures)) {
      stopped.push({ activityGroup: segment.activityGroup, region: segment.region, reason: segment.trouble })
      console.warn(`[leads] segment ${segment.activityGroup} × ${segment.region} repassé en validation manuelle : ${segment.trouble === 'complaints' ? 'plainte' : 'rebonds'}`)
    }
  }
  return stopped
}

export interface AutoDeps {
  ready(limit: number): Promise<string[]>
  validate(id: string): Promise<GestureOutcome>
}

const defaultAutoDeps: AutoDeps = {
  async ready(limit) {
    const { data, error } = await createServiceClient().rpc('lead_auto_ready', { p_limit: limit })
    if (error) throw new Error(`e-mails des segments illisibles : ${error.message}`)
    return ((data ?? []) as { id: string }[]).map((row) => row.id)
  },
  validate: (id) => validateMessage(id, { companyLabel: null, subjectLabel: null }, 'segment'),
}

/** At most this many a pass: more would wait for the cap anyway. */
export const AUTO_VALIDATE_BATCH = 100

/** SUIV-3: the ready e-mails of the automatic segments, validated as the operator would. */
export async function autoValidate(deps: AutoDeps = defaultAutoDeps): Promise<{ validated: number; refused: number }> {
  let validated = 0
  let refused = 0
  for (const id of await deps.ready(AUTO_VALIDATE_BATCH)) {
    const outcome = await deps.validate(id)
    if (outcome.kind === 'done') validated += 1
    if (outcome.kind === 'problem') {
      refused += 1
      // R14: the message and why, never the address — the reasons name none.
      console.warn(`[leads] message ${id} non validé par son segment : ${outcome.message}`)
    }
  }
  return { validated, refused }
}

// ─── RGPD-3: the purge ───────────────────────────────────────────────────────

/** R11: erases the companies without any contact for three years; how many. */
export async function purgeProspects(now: Date = new Date()): Promise<number> {
  const { data, error } = await createServiceClient().rpc('lead_purge', { p_before: purgeBefore(now), p_limit: PURGE_BATCH })
  if (error) throw new Error(`purge non faite : ${error.message}`)
  return Number(data ?? 0)
}
