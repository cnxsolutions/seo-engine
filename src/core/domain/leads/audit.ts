// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the mini-audit of a prospect's site
// docs/cadrage-leads.md AUD-1, AUD-2, R13 (P4)
// ─────────────────────────────────────────────────────────────────────────────
//
// What one read of the site showed (an observation), turned into a dozen
// checks a business owner can act on: each one ok, to improve, or to fix, with
// the figure it rests on. The words that explain them live with the screens
// (lib/leads/audit-text.ts); here, only the rules.
//
// The report is FROZEN in the database (lead_audits.report) the night it is
// built: the public page and the e-mail show what was seen that day, never a
// new crawl at the prospect's click (§ 4.5). `readReport` checks a stored
// report before anything renders it — a row is data, not a promise.
//
// Pure: no network, no database.

export type CheckId =
  | 'https'
  | 'mobile'
  | 'indexable'
  | 'title'
  | 'description'
  | 'h1'
  | 'content'
  | 'pages'
  | 'sitemap'
  | 'city'
  | 'local_data'
  | 'speed'

/** The order the checks are listed in, within one verdict. */
export const CHECK_IDS: readonly CheckId[] = [
  'https',
  'mobile',
  'indexable',
  'title',
  'description',
  'h1',
  'content',
  'pages',
  'sitemap',
  'city',
  'local_data',
  'speed',
]

export type Verdict = 'bad' | 'warn' | 'ok'

const VERDICT_ORDER: readonly Verdict[] = ['bad', 'warn', 'ok']

export interface AuditCheck {
  id: CheckId
  verdict: Verdict
  /** The figure the check rests on (characters, words, pages, milliseconds); null when it has none. */
  value: number | null
}

/** What one read of the site showed. */
export interface SiteObservation {
  /** The URL the home answered from, after the redirects. */
  siteUrl: string
  https: boolean
  /** Time until the home was read, in milliseconds. */
  responseMs: number
  title: string
  metaDescription: string
  h1: string
  /** Visible words of the home. */
  wordCount: number
  /** Distinct pages of the site the home links to. */
  internalPages: number
  /** URLs its sitemap lists; null: no sitemap found. */
  sitemapPages: number | null
  hasViewport: boolean
  robotsNoindex: boolean
  hasLocalBusiness: boolean
  /** The company's town is written on the home; null when the company has no town. */
  cityOnHome: boolean | null
}

export interface AuditReport {
  version: 1
  siteUrl: string
  /** The day the site was read, Paris time (YYYY-MM-DD). */
  readOn: string
  /** Worst first. */
  checks: AuditCheck[]
  /** Three pages we would write for this company (AUD-2). */
  subjects: string[]
}

// Thresholds. Google shows ~60 characters of a title and ~155 of a description;
// below 300 words a home says too little to rank on anything (the same floor as
// the « faible » class of src/core/domain/leads/site.ts).
const TITLE_MIN = 15
const TITLE_MAX = 65
const DESCRIPTION_MIN = 50
const DESCRIPTION_MAX = 160
const CONTENT_EMPTY_WORDS = 100
const CONTENT_THIN_WORDS = 300
const PAGES_FEW = 3
const PAGES_SOME = 10
const SLOW_MS = 1_500
const VERY_SLOW_MS = 3_000

export function auditChecks(site: SiteObservation): AuditCheck[] {
  const title = site.title.trim().length
  const description = site.metaDescription.trim().length
  const pages = Math.max(site.internalPages, site.sitemapPages ?? 0)

  const checks: AuditCheck[] = [
    { id: 'https', verdict: site.https ? 'ok' : 'bad', value: null },
    { id: 'mobile', verdict: site.hasViewport ? 'ok' : 'bad', value: null },
    { id: 'indexable', verdict: site.robotsNoindex ? 'bad' : 'ok', value: null },
    { id: 'title', verdict: title === 0 ? 'bad' : title < TITLE_MIN || title > TITLE_MAX ? 'warn' : 'ok', value: title },
    {
      id: 'description',
      verdict: description === 0 || description < DESCRIPTION_MIN || description > DESCRIPTION_MAX ? 'warn' : 'ok',
      value: description,
    },
    { id: 'h1', verdict: site.h1.trim() === '' ? 'warn' : 'ok', value: null },
    {
      id: 'content',
      verdict: site.wordCount < CONTENT_EMPTY_WORDS ? 'bad' : site.wordCount < CONTENT_THIN_WORDS ? 'warn' : 'ok',
      value: site.wordCount,
    },
    { id: 'pages', verdict: pages < PAGES_FEW ? 'bad' : pages < PAGES_SOME ? 'warn' : 'ok', value: pages },
    { id: 'sitemap', verdict: site.sitemapPages === null ? 'warn' : 'ok', value: site.sitemapPages },
    ...(site.cityOnHome === null ? [] : [{ id: 'city' as const, verdict: site.cityOnHome ? ('ok' as const) : ('warn' as const), value: null }]),
    { id: 'local_data', verdict: site.hasLocalBusiness ? 'ok' : 'warn', value: null },
    {
      id: 'speed',
      verdict: site.responseMs > VERY_SLOW_MS ? 'bad' : site.responseMs > SLOW_MS ? 'warn' : 'ok',
      value: Math.round(site.responseMs),
    },
  ]
  return sortChecks(checks)
}

/** Worst first, then in the order of CHECK_IDS. */
export function sortChecks(checks: readonly AuditCheck[]): AuditCheck[] {
  return [...checks].sort(
    (a, b) => VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict) || CHECK_IDS.indexOf(a.id) - CHECK_IDS.indexOf(b.id),
  )
}

export function buildReport(site: SiteObservation, subjects: readonly string[], readOn: string): AuditReport {
  return { version: 1, siteUrl: site.siteUrl, readOn, checks: auditChecks(site), subjects: [...subjects] }
}

/** The checks to name first — in the e-mail, the worst few. */
export function headlineChecks(report: AuditReport, count = 3): AuditCheck[] {
  return report.checks.filter((check) => check.verdict !== 'ok').slice(0, count)
}

export function countByVerdict(report: AuditReport): Record<Verdict, number> {
  const counts: Record<Verdict, number> = { bad: 0, warn: 0, ok: 0 }
  for (const check of report.checks) counts[check.verdict] += 1
  return counts
}

// ─── A stored report ─────────────────────────────────────────────────────────

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A report read back from the database, checked field by field; null when it is not one. */
export function readReport(value: unknown): AuditReport | null {
  if (!isRecord(value) || value.version !== 1) return null
  const { siteUrl, readOn, checks, subjects } = value
  if (typeof siteUrl !== 'string' || !/^https?:\/\//.test(siteUrl)) return null
  if (typeof readOn !== 'string' || !DAY.test(readOn)) return null
  if (!Array.isArray(checks) || !Array.isArray(subjects)) return null
  if (!subjects.every((subject) => typeof subject === 'string')) return null

  const read: AuditCheck[] = []
  for (const check of checks) {
    if (!isRecord(check)) return null
    const { id, verdict, value: figure } = check
    if (!CHECK_IDS.includes(id as CheckId) || !VERDICT_ORDER.includes(verdict as Verdict)) return null
    if (figure !== null && (typeof figure !== 'number' || !Number.isFinite(figure))) return null
    read.push({ id: id as CheckId, verdict: verdict as Verdict, value: figure })
  }
  return { version: 1, siteUrl, readOn, checks: sortChecks(read), subjects: subjects as string[] }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
