// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the record of each day's collection (migrations 033, 034)
// docs/cadrage-leads.md SRC-1, SRC-4, recettes P1 and P2
// ─────────────────────────────────────────────────────────────────────────────
//
// One row per day and per source — the companies read in Sirene, the .fr
// listed by AFNIC, the firms in business of one department: whether it ran, and its figures — read, kept, excluded per
// reason. The recettes read exactly these numbers, and the screen shows them. The scheduler runs in ONE process (CLAUDE.md), and its
// job guard keeps two collections from overlapping: no claim protocol is needed
// beyond the uniqueness of the day.

import { createServiceClient } from '@/lib/supabase'
import { DOMAIN_LIST_EXCLUSIONS, type DomainListExclusion } from '@/src/core/domain/leads/domains'
import { INTAKE_EXCLUSIONS, type IntakeExclusion } from '@/src/core/domain/leads/intake'

export type CollectionStatus = 'running' | 'done' | 'failed'

/** Sirene: the companies processed that day. AFNIC: the .fr registered that day. Stock: the firms in business of a department, read that day (P9e). */
export type CollectionSource = 'sirene' | 'afnic' | 'sirene_stock'

export type CollectionExclusion = IntakeExclusion | DomainListExclusion

/** Every reason, in the order the screen lists them. */
export const COLLECTION_EXCLUSIONS: readonly CollectionExclusion[] = [...INTAKE_EXCLUSIONS, ...DOMAIN_LIST_EXCLUSIONS]

export type CollectionExclusions = Readonly<Partial<Record<CollectionExclusion, number>>>

/** A day's figures, whatever the source. */
export interface CollectionSummary {
  read: number
  kept: number
  excluded: CollectionExclusions
}

export interface CollectionRecord {
  source: CollectionSource
  day: string
  /** `sirene_stock` only. */
  department: string | null
  status: CollectionStatus
  readCount: number
  keptCount: number
  excluded: CollectionExclusions
  errorMessage: string | null
  startedAt: string
  finishedAt: string | null
}

interface CollectionRow {
  source: CollectionSource
  day: string
  department: string | null
  status: CollectionStatus
  read_count: number
  kept_count: number
  excluded: CollectionExclusions
  error_message: string | null
  started_at: string
  finished_at: string | null
}

const COLUMNS = 'source,day,department,status,read_count,kept_count,excluded,error_message,started_at,finished_at'

/** An error message as the screen may show it: the source's words, bounded. */
const MAX_ERROR_LENGTH = 500

function recordOf(row: CollectionRow): CollectionRecord {
  return {
    source: row.source,
    day: row.day,
    department: row.department,
    status: row.status,
    readCount: row.read_count,
    keptCount: row.kept_count,
    excluded: row.excluded ?? {},
    errorMessage: row.error_message,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  }
}

/** The days from `since` on that `source` has already collected for good. */
export async function doneDaysSince(source: CollectionSource, since: string): Promise<Set<string>> {
  const { data, error } = await createServiceClient()
    .from('lead_collections')
    .select('day')
    .eq('source', source)
    .eq('status', 'done')
    .gte('day', since)
  if (error) throw new Error(`collectes illisibles : ${error.message}`)
  return new Set((data ?? []).map((row: { day: string }) => row.day))
}

/** The departments whose firms in business were read to the end (P9e). */
export async function doneDepartments(): Promise<Set<string>> {
  const { data, error } = await createServiceClient()
    .from('lead_collections')
    .select('department')
    .eq('source', 'sirene_stock')
    .eq('status', 'done')
  if (error) throw new Error(`collectes illisibles : ${error.message}`)
  return new Set((data ?? []).map((row: { department: string }) => row.department))
}

/** Opens (or reopens, after a failure or a restart) the collection of a day. */
export async function startCollection(source: CollectionSource, day: string, department: string | null = null): Promise<void> {
  const { error } = await createServiceClient()
    .from('lead_collections')
    .upsert(
      {
        source,
        day,
        department,
        status: 'running',
        read_count: 0,
        kept_count: 0,
        excluded: {},
        error_message: null,
        started_at: new Date().toISOString(),
        finished_at: null,
      },
      { onConflict: 'source,day' },
    )
  if (error) throw new Error(`collecte non ouverte : ${error.message}`)
}

export async function finishCollection(source: CollectionSource, day: string, summary: CollectionSummary): Promise<void> {
  await closeCollection(source, day, {
    status: 'done',
    read_count: summary.read,
    kept_count: summary.kept,
    excluded: summary.excluded,
    error_message: null,
  })
}

export async function failCollection(source: CollectionSource, day: string, message: string): Promise<void> {
  await closeCollection(source, day, { status: 'failed', error_message: message.slice(0, MAX_ERROR_LENGTH) })
}

async function closeCollection(source: CollectionSource, day: string, values: Partial<CollectionRow>): Promise<void> {
  const { error } = await createServiceClient()
    .from('lead_collections')
    .update({ ...values, finished_at: new Date().toISOString() })
    .eq('source', source)
    .eq('day', day)
  if (error) throw new Error(`collecte non refermée : ${error.message}`)
}

/** The latest collections, newest first (a week of the three sources by default), for the screen. Bounded: a list always grows. */
export async function latestCollections(limit = 21): Promise<CollectionRecord[]> {
  const { data, error } = await createServiceClient()
    .from('lead_collections')
    .select(COLUMNS)
    .order('day', { ascending: false })
    .order('source', { ascending: false })
    .limit(limit)
  if (error) throw new Error(`collectes illisibles : ${error.message}`)
  return ((data ?? []) as CollectionRow[]).map(recordOf)
}
