// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — how many customers a search is worth
// docs/cadrage-leads.md § P9, rules A6 and A7 (P9d)
// ─────────────────────────────────────────────────────────────────────────────
//
//   searches a month × share of the clicks of one of the first three places
//                    × share of the visitors who call
//
// Every term is shown beside the result, so that the reader can do it again. The
// searches are Google's own figure (Keyword Planner), most often a range. The
// result is rounded down: never more than the sum gives.
//
// Pure: no network, no database.

/** Searches a month for one query: equal bounds when Google gives an exact figure. */
export interface Demand {
  low: number
  high: number
  readOn: string
}

/**
 * Percent of the clicks: 14.8 for the first place of Google's map, 12.6 for the
 * second, 11.9 for the third (First Page Sage, September 2026, 3.67 billion
 * impressions, United States). BrightLocal's older test gives the third 2.9:
 * its 17 % holds for the first place only, not for « one of the three ».
 */
export const FIRST_PLACES_CLICKS = { low: 12, high: 15 } as const
export const CLICKS_STUDY_URL = 'https://firstpagesage.com/reports/google-click-through-rates-ctrs-by-ranking-position/'

/** One visitor in this many calls: an assumption, shown as such, until CNX's own figures replace it. */
export const VISITORS_PER_CALL = 10

/** Customers who may call. By the year when a month brings less than one. */
export interface Customers {
  low: number
  high: number
  per: 'month' | 'year'
}

/** Null when even a year brings nobody: nothing worth saying. */
export function customersFrom({ low, high }: Pick<Demand, 'low' | 'high'>): Customers | null {
  const calls = (searches: number, clicks: number, months: number) => Math.floor((searches * clicks * months) / (100 * VISITORS_PER_CALL))
  const over = (months: number) => ({ low: calls(low, FIRST_PLACES_CLICKS.low, months), high: calls(high, FIRST_PLACES_CLICKS.high, months) })
  const month = over(1)
  if (month.low >= 1) return { ...month, per: 'month' }
  const year = over(12)
  return year.low >= 1 ? { ...year, per: 'year' } : null
}
