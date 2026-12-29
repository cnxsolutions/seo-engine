// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the daily collection of created companies
// docs/cadrage-leads.md SRC-1, SRC-2, § 4.6 (P1)
// ─────────────────────────────────────────────────────────────────────────────
//
// Run once a day by the scheduler (lib/scheduler/cron.ts). For each day not
// collected yet — yesterday, and any missed day of the past week:
//   1. read in Sirene the companies processed that day (src/adapters/leads/sirene.ts);
//   2. check their SIRENs against the opposition list, in a few reads (R1);
//   3. judge each one (src/core/domain/leads/intake.ts);
//   4. save the kept ones, record the day's figures.
//
// The switch of Paramètres (§ 4.6) is read at the start: off, or without a
// Sirene key, nothing is read. A failure stays in this task: it marks the day
// failed, with the source's words, and the next run tries again. Nothing here
// sends anything to anyone.

import { readCreations, SireneUnavailableError } from '@/src/adapters/leads/sirene'
import { CATCH_UP_DAYS, daysToCollect, parisDay, shiftDay } from '@/src/core/domain/leads/collection-days'
import { intakeVerdict, summarizeIntake, type CreatedCompany, type IntakeSummary } from '@/src/core/domain/leads/intake'
import { prospectionSettings, type ProspectionSettings } from '@/lib/settings/values'
import { saveCompanies } from './companies'
import { doneDaysSince, failCollection, finishCollection, startCollection } from './collections'
import { opposedSirens } from './suppressions'

export type DayOutcome =
  | { day: string; status: 'done'; summary: IntakeSummary }
  /** `stopsRun`: a refused key or an exhausted quota, which every following day would meet too. */
  | { day: string; status: 'failed'; message: string; stopsRun: boolean }

export type CollectOutcome =
  | { status: 'off'; reason: 'disabled' | 'no_key' }
  | { status: 'ran'; days: DayOutcome[] }

export interface CollectDeps {
  settings(): Promise<ProspectionSettings>
  readCreations(day: string, apiKey: string): Promise<CreatedCompany[]>
  opposedSirens(sirens: readonly string[]): Promise<Set<string>>
  saveCompanies(companies: readonly CreatedCompany[]): Promise<void>
  doneDaysSince(since: string): Promise<Set<string>>
  startCollection(day: string): Promise<void>
  finishCollection(day: string, summary: IntakeSummary): Promise<void>
  failCollection(day: string, message: string): Promise<void>
  now(): Date
}

const defaultDeps: CollectDeps = {
  settings: prospectionSettings,
  readCreations: (day, apiKey) => readCreations(day, apiKey),
  opposedSirens,
  saveCompanies,
  doneDaysSince: (since) => doneDaysSince('sirene', since),
  startCollection: (day) => startCollection('sirene', day),
  finishCollection: (day, summary) => finishCollection('sirene', day, summary),
  failCollection: (day, message) => failCollection('sirene', day, message),
  now: () => new Date(),
}

export async function collectCreations(deps: CollectDeps = defaultDeps): Promise<CollectOutcome> {
  const settings = await deps.settings()
  if (!settings.enabled) return { status: 'off', reason: 'disabled' }
  if (!settings.sireneKey) return { status: 'off', reason: 'no_key' }

  const today = parisDay(deps.now())
  const days = daysToCollect(today, await deps.doneDaysSince(shiftDay(today, -CATCH_UP_DAYS)))

  const outcomes: DayOutcome[] = []
  for (const day of days) {
    const outcome = await collectDay(day, settings.sireneKey, deps)
    outcomes.push(outcome)
    // Rather than spend the quota on refusals: the days left are caught up by
    // the next run.
    if (outcome.status === 'failed' && outcome.stopsRun) break
  }
  return { status: 'ran', days: outcomes }
}

/** What one reading needs, whatever is read: the day's creations, or the firms of a department (collect-established.ts). */
export type CollectDayDeps = Omit<CollectDeps, 'settings' | 'doneDaysSince' | 'now'>

export async function collectDay(day: string, apiKey: string, deps: CollectDayDeps): Promise<DayOutcome> {
  await deps.startCollection(day)
  try {
    const companies = await deps.readCreations(day, apiKey)
    const opposed = await deps.opposedSirens(companies.map((company) => company.siren))
    const verdicts = companies.map((company) => intakeVerdict(company, { opposedSirens: opposed }))
    await deps.saveCompanies(companies.filter((_, index) => verdicts[index].kept))

    const summary = summarizeIntake(verdicts)
    await deps.finishCollection(day, summary)
    return { day, status: 'done', summary }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // If even this write fails, its error goes up to the scheduler's journal;
    // the day stays `running`, and the next run reopens it.
    await deps.failCollection(day, message)
    const stopsRun = error instanceof SireneUnavailableError && (error.kind === 'auth' || error.kind === 'quota')
    return { day, status: 'failed', message, stopsRun }
  }
}
