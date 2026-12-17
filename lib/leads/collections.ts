// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the record of each day's collection (migration 033)
// docs/cadrage-leads.md SRC-1, recette P1 (P1)
// ─────────────────────────────────────────────────────────────────────────────
//
// One row per collected day: whether it ran, and its figures — read, kept,
// excluded per reason. The recette of P1 reads exactly these numbers, and the
// screen shows them. The scheduler runs in ONE process (CLAUDE.md), and its
// job guard keeps two collections from overlapping: no claim protocol is needed
// beyond the uniqueness of the day.

import { createServiceClient } from '@/lib/supabase'
import type { IntakeSummary } from '@/src/core/domain/leads/intake'

export type CollectionStatus = 'running' | 'done' | 'failed'

export interface CollectionRecord {
  day: string
  status: CollectionStatus
  readCount: number
  keptCount: number
  excluded: IntakeSummary['excluded']
  errorMessage: string | null
  startedAt: string
  finishedAt: string | null
}

interface CollectionRow {
  day: string
  status: CollectionStatus
  read_count: number
  kept_count: number
  excluded: IntakeSummary['excluded']
  error_message: string | null
  started_at: string
  finished_at: string | null
}

const COLUMNS = 'day,status,read_count,kept_count,excluded,error_message,started_at,finished_at'

/** An error message as the screen may show it: the source's words, bounded. */
const MAX_ERROR_LENGTH = 500

function recordOf(row: CollectionRow): CollectionRecord {
  return {
    day: row.day,
    status: row.status,
    readCount: row.read_count,
    keptCount: row.kept_count,
    excluded: row.excluded ?? {},
    errorMessage: row.error_message,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  }
}

/** The days from `since` on that are already collected for good. */
export async function doneDaysSince(since: string): Promise<Set<string>> {
  const { data, error } = await createServiceClient()
    .from('lead_collections')
    .select('day')
    .eq('status', 'done')
    .gte('day', since)
  if (error) throw new Error(`collectes illisibles : ${error.message}`)
  return new Set((data ?? []).map((row: { day: string }) => row.day))
}

/** Opens (or reopens, after a failure or a restart) the collection of a day. */
export async function startCollection(day: string): Promise<void> {
  const { error } = await createServiceClient()
    .from('lead_collections')
    .upsert(
      {
        day,
        status: 'running',
        read_count: 0,
        kept_count: 0,
        excluded: {},
        error_message: null,
        started_at: new Date().toISOString(),
        finished_at: null,
      },
      { onConflict: 'day' },
    )
  if (error) throw new Error(`collecte non ouverte : ${error.message}`)
}

export async function finishCollection(day: string, summary: IntakeSummary): Promise<void> {
  await closeCollection(day, {
    status: 'done',
    read_count: summary.read,
    kept_count: summary.kept,
    excluded: summary.excluded,
    error_message: null,
  })
}

export async function failCollection(day: string, message: string): Promise<void> {
  await closeCollection(day, { status: 'failed', error_message: message.slice(0, MAX_ERROR_LENGTH) })
}

async function closeCollection(day: string, values: Partial<CollectionRow>): Promise<void> {
  const { error } = await createServiceClient()
    .from('lead_collections')
    .update({ ...values, finished_at: new Date().toISOString() })
    .eq('day', day)
  if (error) throw new Error(`collecte non refermée : ${error.message}`)
}

/** The latest collections, newest first, for the screen. Bounded: a list always grows. */
export async function latestCollections(limit = 14): Promise<CollectionRecord[]> {
  const { data, error } = await createServiceClient()
    .from('lead_collections')
    .select(COLUMNS)
    .order('day', { ascending: false })
    .limit(limit)
  if (error) throw new Error(`collectes illisibles : ${error.message}`)
  return ((data ?? []) as CollectionRow[]).map(recordOf)
}
