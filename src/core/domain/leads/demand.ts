// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — how many customers a search is worth
// docs/cadrage-leads.md § P9, rules A6 and A7 (P9d), § P9f (F2)
// ─────────────────────────────────────────────────────────────────────────────
//
//   searches a month × share of the clicks of one of the first three places
//                    × share of the visitors who call
//
// An online shop is not called: there, the sum stops at the visits.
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

/** Customers who may call, or visits. By the year when a month brings less than one. */
export interface Estimate {
  low: number
  high: number
  per: 'month' | 'year'
}

/** Null when even a year brings nobody: nothing worth saying. */
export const customersFrom = (demand: Searches): Estimate | null => estimate(demand, FIRST_PLACES_CLICKS, VISITORS_PER_CALL)

/**
 * Percent of the clicks on the ordinary results, from the third place to the first
 * (same study). Google's AI answer, when it is shown, takes most of them.
 */
export const RESULT_CLICKS = { withAi: { low: 0.8, high: 3.6 }, alone: { low: 5.8, high: 22.6 } } as const
export const resultClicks = (aiShown: boolean): Clicks => (aiShown ? RESULT_CLICKS.withAi : RESULT_CLICKS.alone)

/** The visits one of the first three places of the results brings. */
export const visitsFrom = (demand: Searches, aiShown: boolean): Estimate | null => estimate(demand, resultClicks(aiShown), 1)

type Searches = Pick<Demand, 'low' | 'high'>
type Clicks = { readonly low: number; readonly high: number }

function estimate({ low, high }: Searches, clicks: Clicks, visitorsPerOne: number): Estimate | null {
  // Tenths of a percent: whole numbers, so that the rounding down is the reader's too.
  const count = (searches: number, share: number, months: number) => Math.floor((searches * Math.round(share * 10) * months) / (1_000 * visitorsPerOne))
  const over = (months: number) => ({ low: count(low, clicks.low, months), high: count(high, clicks.high, months) })
  const month = over(1)
  if (month.low >= 1) return { ...month, per: 'month' }
  const year = over(12)
  return year.low >= 1 ? { ...year, per: 'year' } : null
}
