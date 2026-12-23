// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the mini-audit of a prospect's site
// docs/cadrage-leads.md AUD-1, R13 (P4, rules rewritten in P8)
// ─────────────────────────────────────────────────────────────────────────────
//
// What one read of the site showed (an observation), turned into a few checks
// a business owner can act on: each one ok, to improve, or to fix, with the
// figure it rests on. The words that explain them live with the screens
// (lib/leads/audit-text.ts); here, only the rules.
//
// A check exists only if the prospect can verify it on their own site and would
// lose customers over it. The first night of real audits (23/12/2026) showed
// what happens otherwise: nine sites in ten were marked down for contact
// details « Google cannot read », a third for a description a little too long.
// A site with nothing wrong is told so.
//
// The report is FROZEN in the database (lead_audits.report) the night it is
// built: the public page and the e-mail show what was seen that day, never a
// new crawl at the prospect's click (§ 4.5). `readReport` checks a stored
// report before anything renders it — a row is data, not a promise.
//
// Pure: no network, no database.

/** Most costly first: the order the checks are listed in, within one verdict. */
export const CHECK_IDS = ['indexable', 'https', 'mobile', 'title', 'content', 'pages', 'phone', 'description', 'speed'] as const
export type CheckId = (typeof CHECK_IDS)[number]

/** Checks of the reports built before P8, no longer shown (migration 045 has them built again). */
const RETIRED_CHECK_IDS: readonly string[] = ['h1', 'sitemap', 'city', 'local_data']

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
  /** The title says something besides the name of the site. */
  titleSaysMore: boolean
  metaDescription: string
  /** Visible words of the home. */
  wordCount: number
  /** Distinct pages of the site the home links to, itself excluded. */
  internalPages: number
  /** URLs its sitemap lists; null: no sitemap found. */
  sitemapPages: number | null
  hasViewport: boolean
  robotsNoindex: boolean
  /** A phone number shown on the home can be tapped to call; null when it shows none. */
  phoneTappable: boolean | null
}

/** The home as it introduces itself to Google: what the audit quotes. */
export interface SeenHome {
  title: string
  description: string
}

export interface AuditReport {
  version: 1
  siteUrl: string
  /** The day the site was read, Paris time (YYYY-MM-DD). */
  readOn: string
  /** Null on a report built before P8: no e-mail is written from it. */
  seen: SeenHome | null
  /** Worst first. */
  checks: AuditCheck[]
}

/** Shorter, a description says nothing worth a click. Longer than Google shows is no fault. */
const DESCRIPTION_MIN = 50
/** Shorter, a home cannot name a trade, its services and where it works. */
const CONTENT_THIN_WORDS = 150
/** The home and one other page, which is often the legal notice. */
const PAGES_FEW = 2
/** One read on one day proves no more than an evident slowness. */
const VERY_SLOW_MS = 3_000
/** A stranger's page writes these: enough to quote, no more. */
const QUOTE_MAX = 300

export function auditChecks(site: SiteObservation): AuditCheck[] {
  const title = site.title.trim()
  const description = site.metaDescription.trim().length
  // The home counts: a site whose home links nowhere has one page, not none.
  const pages = Math.max(site.internalPages + 1, site.sitemapPages ?? 0)

  const checks: AuditCheck[] = [
    { id: 'indexable', verdict: site.robotsNoindex ? 'bad' : 'ok', value: null },
    { id: 'https', verdict: site.https ? 'ok' : 'bad', value: null },
    { id: 'mobile', verdict: site.hasViewport ? 'ok' : 'bad', value: null },
    { id: 'title', verdict: title === '' ? 'bad' : site.titleSaysMore ? 'ok' : 'warn', value: title.length },
    { id: 'content', verdict: site.wordCount < CONTENT_THIN_WORDS ? 'warn' : 'ok', value: site.wordCount },
    { id: 'pages', verdict: pages <= PAGES_FEW ? 'warn' : 'ok', value: pages },
    ...(site.phoneTappable === null ? [] : [{ id: 'phone' as const, verdict: site.phoneTappable ? ('ok' as const) : ('warn' as const), value: null }]),
    { id: 'description', verdict: description < DESCRIPTION_MIN ? 'warn' : 'ok', value: description },
    { id: 'speed', verdict: site.responseMs > VERY_SLOW_MS ? 'bad' : 'ok', value: Math.round(site.responseMs) },
  ]
  return sortChecks(checks)
}

/** Worst first, then in the order of CHECK_IDS. */
export function sortChecks(checks: readonly AuditCheck[]): AuditCheck[] {
  return [...checks].sort(
    (a, b) => VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict) || CHECK_IDS.indexOf(a.id) - CHECK_IDS.indexOf(b.id),
  )
}

export function buildReport(site: SiteObservation, readOn: string): AuditReport {
  const seen: SeenHome = {
    title: site.title.trim().slice(0, QUOTE_MAX),
    description: site.metaDescription.trim().slice(0, QUOTE_MAX),
  }
  return { version: 1, siteUrl: site.siteUrl, readOn, seen, checks: auditChecks(site) }
}

/** The checks to name first — in the e-mail, the worst few. */
export function headlineChecks(report: AuditReport, count = 3): AuditCheck[] {
  return report.checks.filter((check) => check.verdict !== 'ok').slice(0, count)
}

// ─── A stored report ─────────────────────────────────────────────────────────

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A report read back from the database, checked field by field; null when it is not one. */
export function readReport(value: unknown): AuditReport | null {
  if (!isRecord(value) || value.version !== 1) return null
  const { siteUrl, readOn, checks } = value
  if (typeof siteUrl !== 'string' || !/^https?:\/\//.test(siteUrl)) return null
  if (typeof readOn !== 'string' || !DAY.test(readOn)) return null
  if (!Array.isArray(checks)) return null
  const seen = readSeen(value.seen)
  if (seen === undefined) return null

  const read: AuditCheck[] = []
  for (const check of checks) {
    if (!isRecord(check)) return null
    const { id, verdict, value: figure } = check
    if (RETIRED_CHECK_IDS.includes(id as string)) continue
    if (!CHECK_IDS.includes(id as CheckId) || !VERDICT_ORDER.includes(verdict as Verdict)) return null
    if (figure !== null && (typeof figure !== 'number' || !Number.isFinite(figure))) return null
    read.push({ id: id as CheckId, verdict: verdict as Verdict, value: figure })
  }
  return { version: 1, siteUrl, readOn, seen, checks: sortChecks(read) }
}

/** Null when the report has none (built before P8); undefined when it is not one. */
function readSeen(value: unknown): SeenHome | null | undefined {
  if (value === undefined || value === null) return null
  if (!isRecord(value) || typeof value.title !== 'string' || typeof value.description !== 'string') return undefined
  return { title: value.title, description: value.description }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
