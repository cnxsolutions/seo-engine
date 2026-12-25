// ─────────────────────────────────────────────────────────────────────────────
// The facts of the « Résultats » screen (U5)
// SEO Engine - Supabase, service key, named columns.
// ─────────────────────────────────────────────────────────────────────────────
//
// Every read THROWS: figures that could not be read must never look like a site
// that nobody visits.

import { getGoogleConnection } from '@/lib/google/client'
import { DEFAULT_PLANNING_WINDOW_DAYS, fetchGscRows, getGscCoverage, publicationDate, type GscRawRow, type PublishedGeneration } from '@/lib/google/performance'
import { brandForms } from '@/lib/google/query-match'
import { buildTracking, TRACKING_LOOKBACK_DAYS, TRACKING_PAGE_LIMIT, type TrackedGeneration } from '@/lib/google/tracking'
import { countIndexStates, listIndexingOf } from '@/lib/indexing/store'
import { createServiceClient } from '@/lib/supabase'
import { FIGURES_DAYS, type ResultsFacts } from './state'

const DAY_MS = 86_400_000
const dayBefore = (day: Date, days: number) => new Date(day.getTime() - days * DAY_MS).toISOString().slice(0, 10)

function fail(what: string, message: string): never {
  throw new Error(`résultats : ${what} (${message})`)
}

export async function readResultsFacts(site: { id: string; name: string; url: string }, now: Date): Promise<ResultsFacts> {
  const [connection, coverage, generations, notVisible, states] = await Promise.all([
    getGoogleConnection(site.id),
    getGscCoverage(site.id),
    onlinePages(site.id, now),
    countNotVisible(site.id),
    countIndexStates(site.id),
  ])
  // Rows without a last day: that read failed on its own, and would pass for a site never measured.
  if (!coverage.readable || (coverage.rowCount > 0 && !coverage.lastDate)) fail('mesures illisibles', 'gsc_performance')

  const facts: ResultsFacts = {
    connection: !connection ? 'none' : connection.gsc_site_url ? 'ok' : 'no_property',
    lastDataDate: coverage.lastDate,
    totals: { impressions: 0, clicks: 0 },
    pages: [],
    unexpected: [],
    known: new Map(),
    states,
    notVisible,
  }
  if (!coverage.lastDate) return facts

  // From the oldest page, and at least over the window the next plan reads: what
  // becomes of a search nobody aimed at is judged on the same days.
  const from = generations.reduce((min, { publishedAt }) => {
    const day = publishedAt.toISOString().slice(0, 10)
    return day < min ? day : min
  }, dayBefore(now, DEFAULT_PLANNING_WINDOW_DAYS))
  const [rows, known] = await Promise.all([
    fetchGscRows(site.id, from, coverage.lastDate),
    listIndexingOf(site.id, generations.map(({ id }) => id)),
  ])
  if (!rows) fail('mesures illisibles', 'gsc_performance')

  return {
    ...facts,
    ...buildTracking({ generations, rows, lastDataDate: coverage.lastDate, now, brands: brandForms(site) }),
    totals: totalsOf(rows, coverage.lastDate),
    known: new Map(known.flatMap((row) => (row.generation_id ? [[row.generation_id, row]] : []))),
  }
}

/** The last days Google reports on, not the last days of the calendar: it is two to three days behind. */
function totalsOf(rows: readonly GscRawRow[], lastDataDate: string): ResultsFacts['totals'] {
  const start = dayBefore(new Date(`${lastDataDate}T00:00:00Z`), FIGURES_DAYS - 1)
  const recent = rows.filter(({ date }) => date >= start)
  return {
    impressions: recent.reduce((total, { impressions }) => total + impressions, 0),
    clicks: recent.reduce((total, { clicks }) => total + clicks, 0),
  }
}

/** Same rule as « Pages »: a page the site keeps to itself is not online. Null predates the column: online. */
const ONLINE = 'publish_live.is.null,publish_live.eq.true'

async function onlinePages(siteId: string, now: Date): Promise<TrackedGeneration[]> {
  const { data, error } = await createServiceClient()
    .from('generations')
    .select('id, title, focus_keyword, published_url, published_at, updated_at')
    .eq('site_id', siteId)
    .eq('status', 'published')
    .not('published_url', 'is', null)
    .or(ONLINE)
    .order('published_at', { ascending: false, nullsFirst: false })
    .order('id')
    .limit(TRACKING_PAGE_LIMIT)
    .overrideTypes<PublishedGeneration[], { merge: false }>()
  if (error) fail('pages illisibles', error.message)

  const horizon = new Date(now.getTime() - TRACKING_LOOKBACK_DAYS * DAY_MS)
  return (data ?? []).flatMap((row) => {
    const publishedAt = publicationDate(row)
    return publishedAt && publishedAt >= horizon
      ? [{ id: row.id, title: row.title, focusKeyword: row.focus_keyword, pageUrl: row.published_url, publishedAt }]
      : []
  })
}

async function countNotVisible(siteId: string): Promise<number> {
  const { count, error } = await createServiceClient()
    .from('generations')
    .select('id', { count: 'exact', head: true })
    .eq('site_id', siteId)
    .eq('status', 'published')
    .eq('publish_live', false)
  if (error) fail('pages illisibles', error.message)
  return count ?? 0
}
