// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the accounting firms already in business, one department a day
// docs/cadrage-leads.md § P9 (P9e)
// ─────────────────────────────────────────────────────────────────────────────
//
// Run by the scheduler right after the creations of the day, under the same
// switch. It reads one department of the list typed in Paramètres, through the
// same entry rules and the same opposition list, and saves what is kept. The
// rest of the module takes over from there: domains, sites, qualification.
//
// One a day: a large department is several days of creations at once, and the
// domains are looked for oldest company first. A department that fails is read
// again the next day. Nothing here sends anything to anyone.

import { readEstablished } from '@/src/adapters/leads/sirene'
import { parisDay, shiftDay } from '@/src/core/domain/leads/collection-days'
import { ESTABLISHED_ACTIVITY, ESTABLISHED_AFTER_DAYS, nextDepartment } from '@/src/core/domain/leads/established'
import type { CreatedCompany } from '@/src/core/domain/leads/intake'
import { accountantDepartments, prospectionSettings, type ProspectionSettings } from '@/lib/settings/values'
import { collectDay, type DayOutcome } from './collect'
import { doneDaysSince, doneDepartments, failCollection, finishCollection, startCollection, type CollectionSummary } from './collections'
import { saveEstablished } from './companies'
import { opposedSirens } from './suppressions'

export type EstablishedOutcome =
  | { status: 'off'; reason: 'disabled' | 'no_key' | 'nothing_left' | 'done_today' }
  | { status: 'ran'; department: string; outcome: DayOutcome }

export interface EstablishedDeps {
  settings(): Promise<ProspectionSettings>
  departments(): Promise<readonly string[]>
  doneDepartments(): Promise<Set<string>>
  doneDaysSince(since: string): Promise<Set<string>>
  readEstablished(department: string, createdBefore: string, apiKey: string): Promise<CreatedCompany[]>
  opposedSirens(sirens: readonly string[]): Promise<Set<string>>
  saveCompanies(companies: readonly CreatedCompany[]): Promise<void>
  startCollection(day: string, department: string): Promise<void>
  finishCollection(day: string, summary: CollectionSummary): Promise<void>
  failCollection(day: string, message: string): Promise<void>
  now(): Date
}

const defaultDeps: EstablishedDeps = {
  settings: prospectionSettings,
  departments: accountantDepartments,
  doneDepartments,
  doneDaysSince: (since) => doneDaysSince('sirene_stock', since),
  readEstablished: (department, createdBefore, apiKey) => readEstablished({ activity: ESTABLISHED_ACTIVITY, department, createdBefore }, apiKey),
  opposedSirens,
  saveCompanies: saveEstablished,
  startCollection: (day, department) => startCollection('sirene_stock', day, department),
  finishCollection: (day, summary) => finishCollection('sirene_stock', day, summary),
  failCollection: (day, message) => failCollection('sirene_stock', day, message),
  now: () => new Date(),
}

export async function collectEstablished(deps: EstablishedDeps = defaultDeps): Promise<EstablishedOutcome> {
  const settings = await deps.settings()
  if (!settings.enabled) return { status: 'off', reason: 'disabled' }
  if (!settings.sireneKey) return { status: 'off', reason: 'no_key' }

  const today = parisDay(deps.now())
  const department = nextDepartment(await deps.departments(), await deps.doneDepartments())
  if (!department) return { status: 'off', reason: 'nothing_left' }
  // A row is a day: a second department today would erase that the first was read.
  if ((await deps.doneDaysSince(today)).has(today)) return { status: 'off', reason: 'done_today' }

  const outcome = await collectDay(today, settings.sireneKey, {
    ...deps,
    readCreations: (day, apiKey) => deps.readEstablished(department, shiftDay(day, -ESTABLISHED_AFTER_DAYS), apiKey),
    startCollection: (day) => deps.startCollection(day, department),
  })
  return { status: 'ran', department, outcome }
}
