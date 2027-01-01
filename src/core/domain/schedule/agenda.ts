// ─────────────────────────────────────────────────────────────────────────────
// The hours of everything the tool does on its own — Pure
// docs/design.md § 9.8
// ─────────────────────────────────────────────────────────────────────────────
//
// One list, two readers: the scheduler starts the tasks at these hours
// (lib/scheduler/cron.ts), and the screens announce them (lib/schedule). An hour
// written anywhere else ends up announcing a pass that no longer exists.
//
// The server's Chrome does one thing at a time: the Keyword Planner, the
// indexing requests, Google Maps, the profiles and their posts never share an hour.

import { POSTING_PASSES } from '@/src/core/domain/gbp/posting'
import { PLANNER_PASSES, PLANNER_RHYTHM } from '@/src/core/domain/keywords/queue'
import { SENDING_HOURS, SENDING_PASS_MINUTES } from '@/src/core/domain/leads/sending'
import { STANDING_PASSES } from '@/src/core/domain/leads/standing'
import { at, type Rhythm, type RunDays } from './passes'

const lastStanding = STANDING_PASSES[STANDING_PASSES.length - 1]
const SENDING_PASSES = Array.from({ length: ((SENDING_HOURS.end - SENDING_HOURS.start) * 60) / SENDING_PASS_MINUTES }, (_, index) => at(SENDING_HOURS.start) + index * SENDING_PASS_MINUTES)

export const AGENDA = {
  /** INSEE publishes each morning what it registered the day before, and advises to look at 10:00. */
  companies: { passes: [at(11)], days: 'daily' },
  /** The prospects' sites, then their audits, then the e-mails to validate, one after the other. */
  night: { passes: [at(1, 30)], days: 'daily' },
  /** What the prospects of the night sell, then the online shops on Google: no Chrome, so no hour to share. */
  reading: { passes: [at(6)], days: 'daily' },
  places: { passes: STANDING_PASSES, days: 'weekdays' },
  /** Asked for after the last pass on Maps: answered at the Keyword Planner's next one, at the earliest. */
  volumes: { passes: PLANNER_PASSES.filter((pass) => pass > lastStanding).slice(0, 1), days: 'weekdays', lateBy: PLANNER_RHYTHM.lateBy },
  sending: { passes: SENDING_PASSES, days: 'working' },

  planner: PLANNER_RHYTHM,
  volumeRefresh: { passes: [at(10, 50)], days: 'daily' },

  searchConsole: { passes: [at(4)], days: 'daily' },
  /** After Search Console, not beside it: both draw on the same connections. */
  indexCheck: { passes: [at(5)], days: 'daily' },
  /** In the daytime and spread out, as a person would. */
  indexRequests: { passes: [at(10), at(14), at(17, 30)], days: 'daily', lateBy: PLANNER_RHYTHM.lateBy },
  profiles: { passes: [at(9)], days: 'tuesdays' },
  /** Shops are open at 16:00: Maps ranks by that too. */
  maps: { passes: [at(16)], days: 'tuesdays' },
  posts: { passes: POSTING_PASSES, days: 'daily' },
} as const satisfies Record<string, Rhythm>

/** The tasks that never stop looking, every so many minutes. */
export const EVERY_MINUTES = { pages: 15, subjects: 5, clientRequests: 2, clientEmails: 2 } as const

const CRON_DAYS: Readonly<Record<RunDays, string>> = {
  daily: '*',
  weekdays: '1-5',
  // The public holidays are left out by the task itself.
  working: '1-5',
  // Every day: a Tuesday missed is caught up the next day, and a week done is not done again (isDueThisWeek).
  tuesdays: '*',
}

export const cronExpression = (pass: number, days: RunDays): string => `${pass % 60} ${Math.floor(pass / 60)} * * ${CRON_DAYS[days]}`
