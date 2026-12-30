// ─────────────────────────────────────────────────────────────────────────────
// When a scheduled task starts next — Pure
// ─────────────────────────────────────────────────────────────────────────────
//
// The scheduler's clock and the operator's are the same: Paris.

import { isFrenchPublicHoliday } from '@/src/core/domain/leads/holidays'

/** A moment of the Paris calendar. */
export interface ParisTime {
  /** « 2026-12-25 » */
  day: string
  /** Minutes since midnight. */
  minutes: number
}

/**
 * The days a task runs. `working`: weekdays, public holidays apart. `tuesdays`:
 * once a week, the week opening on Tuesday.
 */
export type RunDays = 'daily' | 'weekdays' | 'working' | 'tuesdays'

/** The hours a task starts at, in minutes of the Paris day, and its days. */
export interface Rhythm {
  passes: readonly number[]
  days: RunDays
  /** It starts up to this many minutes after its hour, never twice at the same minute. */
  lateBy?: number
}

export const at = (hour: number, minute = 0): number => hour * 60 + minute

const PARIS_CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
})

export function parisTime(now: Date): ParisTime {
  const parts = Object.fromEntries(PARIS_CLOCK.formatToParts(now).map(({ type, value }) => [type, value]))
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: at(Number(parts.hour), Number(parts.minute)) }
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function runsOn(day: string, days: RunDays): boolean {
  if (days === 'daily') return true
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
  if (days === 'tuesdays') return weekday === 2
  return weekday >= 1 && weekday <= 5 && (days === 'weekdays' || !isFrenchPublicHoliday(day))
}

/** The nth pass still to come, 1 for the next one. One that has begun is not to come. */
export function nthPass({ passes, days }: Rhythm, nth: number, now: Date): ParisTime {
  const { day: today, minutes } = parisTime(now)
  let left = nth
  for (let day = today; ; day = addDays(day, 1)) {
    if (!runsOn(day, days)) continue
    const hours = day === today ? passes.filter((pass) => pass > minutes) : passes
    if (left <= hours.length) return { day, minutes: hours[left - 1] }
    left -= hours.length
  }
}
