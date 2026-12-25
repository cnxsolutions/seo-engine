// ─────────────────────────────────────────────────────────────────────────────
// The days of a month, for the calendar of the « Pages » screen (U4)
// SEO Engine - Pure. A month is `YYYY-MM`, a day `YYYY-MM-DD`: no time zone.
// ─────────────────────────────────────────────────────────────────────────────

import { parisTime } from '@/src/core/domain/keywords/queue'

const utc = (day: string) => new Date(`${day}T00:00:00Z`)
const iso = (date: Date) => date.toISOString().slice(0, 10)

/** The month asked for in the address; the current one when it says nothing readable. */
export function readMonth(value: string | undefined, now: Date): string {
  return value && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value) ? value : parisTime(now).day.slice(0, 7)
}

export function shiftMonth(month: string, by: number): string {
  const first = utc(`${month}-01`)
  first.setUTCMonth(first.getUTCMonth() + by)
  return iso(first).slice(0, 7)
}

/** « décembre 2026 » */
export const monthLabel = (month: string): string =>
  utc(`${month}-01`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** Whole weeks from Monday to Sunday: the first and the last may hold days of the months around. */
export function monthWeeks(month: string): string[][] {
  const day = utc(`${month}-01`)
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7))
  const weeks: string[][] = []
  do {
    weeks.push(Array.from({ length: 7 }, () => {
      const current = iso(day)
      day.setUTCDate(day.getUTCDate() + 1)
      return current
    }))
  } while (iso(day).slice(0, 7) === month)
  return weeks
}
