// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — which days the collection reads
// docs/cadrage-leads.md SRC-1, R6 (P1)
// ─────────────────────────────────────────────────────────────────────────────
//
// A company created on day C is often registered in Sirene days, or weeks,
// later. Reading « companies created yesterday » would miss every late
// registration; the collection reads instead the companies INSEE PROCESSED on a
// given day, keeping those created within the contact window (R6: J+3 to J+30).
//
// A day is collected once it is over and INSEE has published it (each
// morning, the changes of the day before). A day the collection could not
// read — server down, Sirene unavailable — is caught up on the following runs,
// a week back at most.
//
// Pure: dates are `YYYY-MM-DD` strings, computed in UTC on purpose (a date
// without a time has no time zone); only « today » is read in Paris time.

/** How far back a missed day is still caught up. */
export const CATCH_UP_DAYS = 7

/**
 * R6: a contact is useful up to J+30 after the creation. A company processed
 * today but created earlier than that is past its window; a creation date a
 * little ahead (a declared start of activity) is kept.
 */
export const CREATION_LOOKBACK_DAYS = 30
export const CREATION_LOOKAHEAD_DAYS = 30

const PARIS_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })

/** Today in Paris, `YYYY-MM-DD`: the collection's « yesterday » is a French one. */
export function parisDay(now: Date): string {
  return PARIS_DAY.format(now)
}

export function shiftDay(day: string, delta: number): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + delta)
  return date.toISOString().slice(0, 10)
}

/** The days still to collect, oldest first: from a week ago to yesterday, minus those already done. */
export function daysToCollect(today: string, done: ReadonlySet<string>, catchUp = CATCH_UP_DAYS): string[] {
  const days: string[] = []
  for (let back = catchUp; back >= 1; back--) {
    const day = shiftDay(today, -back)
    if (!done.has(day)) days.push(day)
  }
  return days
}

/** The creation dates a company processed on `day` may carry to be read at all. */
export function creationWindow(day: string): { from: string; to: string } {
  return { from: shiftDay(day, -CREATION_LOOKBACK_DAYS), to: shiftDay(day, CREATION_LOOKAHEAD_DAYS) }
}
