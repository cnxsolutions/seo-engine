// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the French public holidays
// docs/cadrage-leads.md MAIL-5 (« jours ouvrés »)
// ─────────────────────────────────────────────────────────────────────────────
//
// No prospecting e-mail leaves on a public holiday: the company is closed, the
// e-mail waits in the inbox under those of the next morning, and an e-mail
// sent on Christmas Day reads as automated. The eleven holidays of the Code du
// travail (art. L3133-1), the same everywhere in France: Alsace-Moselle and
// the overseas departments add their own, which a nationwide send ignores.
//
// Pure: days are `YYYY-MM-DD` strings.

import { shiftDay } from './collection-days'

const FIXED: readonly string[] = ['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25']

/** Easter Sunday of `year` in the Gregorian calendar (Meeus, Jones and Butcher). */
export function easterSunday(year: number): string {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** The eleven public holidays of `year`, in date order. */
export function frenchPublicHolidays(year: number): string[] {
  const easter = easterSunday(year)
  const movable = [
    shiftDay(easter, 1), // lundi de Pâques
    shiftDay(easter, 39), // Ascension
    shiftDay(easter, 50), // lundi de Pentecôte
  ]
  return [...FIXED.map((monthDay) => `${year}-${monthDay}`), ...movable].sort()
}

/** Whether `day` is a French public holiday. */
export function isFrenchPublicHoliday(day: string): boolean {
  return frenchPublicHolidays(Number(day.slice(0, 4))).includes(day)
}
