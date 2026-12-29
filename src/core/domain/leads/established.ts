// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the accounting firms already in business
// docs/cadrage-leads.md § P9 (P9e)
// ─────────────────────────────────────────────────────────────────────────────
//
// The daily collection reads companies being created: an accounting firm of a
// few days almost never has a site yet. CNX wants accountants first
// (29/12/2026), so the firms already in business are read too, one department a
// day, from the list typed in Paramètres > Prospection. No department, no
// reading.
//
// Pure: no network, no database.

import { shiftDay } from './collection-days'

/** Accounting, in both nomenclatures: 69.20Z in NAF rév. 2, 69.20 and a letter in NAF 2025 (January 2027). */
export const ESTABLISHED_ACTIVITY = '69.20'

/** Younger, a company is the daily collection's: its reviews at J+30 and J+60 included (QUAL-5). */
export const ESTABLISHED_AFTER_DAYS = 90

/**
 * R6 is about the month in which a new company looks for its providers. A firm
 * in business has no such month: this bounds how old what we know of it may be.
 */
export const ESTABLISHED_CONTACT_DAYS = 180

/** As INSEE writes them: 01 to 95, Corsica as 2A and 2B, 971 to 976. */
const DEPARTMENT = /^(?:0[1-9]|1\d|2[1-9AB]|[3-8]\d|9[0-5]|97[1-46])$/

/** The departments typed in the settings, in their order, and the entries that are not one. */
export function parseDepartments(raw: string): { codes: string[]; invalid: string[] } {
  const entries = raw.split(/[\s,;]+/).map((entry) => entry.toUpperCase()).filter(Boolean)
  return {
    codes: [...new Set(entries.filter((entry) => DEPARTMENT.test(entry)))],
    invalid: entries.filter((entry) => !DEPARTMENT.test(entry)),
  }
}

/** The one to read today: the first typed that was never read to its end. */
export const nextDepartment = (wanted: readonly string[], done: ReadonlySet<string>): string | null =>
  wanted.find((department) => !done.has(department)) ?? null

export const establishedWindow = (collectedOn: string): { from: string; until: string } => ({
  from: collectedOn,
  until: shiftDay(collectedOn, ESTABLISHED_CONTACT_DAYS),
})
