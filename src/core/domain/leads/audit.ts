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
// Version 2 (P9b, docs/cadrage-leads.md § P9) adds what the owner asked for:
// the prospect's place on Google Maps, who is first and what they have more, and
// Google's own test of the site on a phone; P9d, how often the search is made. Each may be missing: its block then
// does not exist, and nothing is guessed. src/core/domain/leads/comparison.ts
// says what comes out of it. A version 1 report still opens.
//
// P10: a site being prepared (`launch`) has a report too. Nothing on it is marked
// down; it says what was read, who is already there, and what to have ready.
//
// P9f: an online shop has its place on Google's first page (`shop`) where the
// others have theirs on Google Maps (`place`), never both.
//
// Pure: no network, no database.

import type { Demand } from './demand'
import { TOOL_IDS, toolFor, type AuditLaunch, type ToolId } from './launch'
import { publicName } from './person-name'
import { isPageOf, type Shelf } from './shelf'
import { AI_ANSWERS, HOLDER_KINDS, shopName, type AiAnswer, type HolderKind, type PageHolder } from './shop'
import type { SiteState } from './site'
import type { Competitor, RankedPlace, SeenPlace, StandingOutcome } from './standing'

/** Most costly first: the order the checks are listed in, within one verdict. `display` is Google's, read from its test (`homeChecks`), never stored. */
export const CHECK_IDS = ['indexable', 'https', 'mobile', 'display', 'title', 'content', 'pages', 'phone', 'description', 'speed'] as const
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
  /** Open to the public, or being prepared (P10). */
  state: SiteState
  /** The words the page announces its site with; null unless `state` is `announced`. */
  announcement: string | null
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

/** Google's test of a home on a phone (PageSpeed Insights), each out of 100; null where it gave no score. */
export interface PhoneTest {
  speed: number | null
  accessibility: number | null
  quality: number | null
  seo: number | null
  /** Until the main content shows, in milliseconds. */
  mainContentMs: number | null
}

/** An establishment as the prospect reads it; without a name, nor a link, when the sign is a person's (A8). */
export interface Leader {
  rank: number
  name: string | null
  website: string | null
  rating: number | null
  reviews: number | null
}

/** Where the prospect stands on Google Maps, for the search a customer types. */
export interface AuditPlace {
  query: string
  outcome: StandingOutcome
  rank: number | null
  resultsRead: number
  readOn: string
  own: { rating: number | null; reviews: number | null } | null
  leaders: Leader[]
}

/** The first with a site of its own: the one the prospect is compared with (A2). */
export interface AuditRival extends Leader {
  pages: number | null
  test: PhoneTest | null
}

/** A site on the first page of Google; without a host, nor a link, when it may be a person's name (A8). */
export interface ShopHolder {
  rank: number
  host: string | null
  url: string | null
  kind: HolderKind | null
}

/** The first specialised shop of the page (B2). */
export interface ShopRival {
  rank: number
  /** Null when it may be a person's: it is then « une autre boutique », without a link (A8). */
  name: string | null
  /** The page Google shows; null with the name. */
  url: string | null
  /** That page is given to the product (B9). */
  page: boolean
  products: number | null
  pages: number | null
  test: PhoneTest | null
}

/** An online shop on Google's first page, for what it sells (P9f). */
export interface AuditShop {
  query: string
  /** Null: not on the first page. */
  rank: number | null
  readOn: string
  /** Google shows pages of its site; null when that could not be asked. */
  known: boolean | null
  ai: AiAnswer
  holders: ShopHolder[]
  shelf: Shelf
  rival: ShopRival | null
}

export interface AuditReport {
  version: 1 | 2
  siteUrl: string
  /** The day the site was read, Paris time (YYYY-MM-DD). */
  readOn: string
  /** Null on a report built before P8: no e-mail is written from it. */
  seen: SeenHome | null
  /** Worst first; none on a site being prepared, which has nothing to correct yet. */
  checks: AuditCheck[]
  /** Null: the site is open. */
  launch: AuditLaunch | null
  /** Null: not looked for yet, or a business nobody looks for in a town. */
  place: AuditPlace | null
  rival: AuditRival | null
  /** Null: not a shop, or nothing to look for. */
  shop: AuditShop | null
  /** How often the search of `place`, or of `shop`, is made; null when Google gave no figure (A7). */
  demand: Demand | null
  test: PhoneTest | null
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
  const pages = pagesOf(site)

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

/** The home counts: a site whose home links nowhere has one page, not none. */
export const pagesOf = (site: Pick<SiteObservation, 'internalPages' | 'sitemapPages'>): number => Math.max(site.internalPages + 1, site.sitemapPages ?? 0)

/** Worst first, then in the order of CHECK_IDS. */
export function sortChecks(checks: readonly AuditCheck[]): AuditCheck[] {
  return [...checks].sort(
    (a, b) => VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict) || CHECK_IDS.indexOf(a.id) - CHECK_IDS.indexOf(b.id),
  )
}

/** What the prospect's place on Google Maps says, once read (lib/leads/standing-store.ts). */
export interface ReadPlace extends Omit<AuditPlace, 'own' | 'leaders'> {
  own: SeenPlace | null
  leaders: readonly RankedPlace[]
  competitor: Competitor | null
}

/** What Google's first page says of a shop, once read, with what both shops have on their shelves. */
export interface ReadShop extends Omit<AuditShop, 'holders' | 'rival'> {
  holders: readonly PageHolder[]
  /** `title`: of its home; empty when it could not be read. */
  rival: { rank: number; host: string; url: string; title: string; products: number | null } | null
}

/** Besides the site itself: each part is null when it could not be read. */
export interface AuditFindings {
  place: ReadPlace | null
  shop: ReadShop | null
  demand: Demand | null
  rivalPages: number | null
  rivalTest: PhoneTest | null
  test: PhoneTest | null
}

const NO_FINDINGS: AuditFindings = { place: null, shop: null, demand: null, rivalPages: null, rivalTest: null, test: null }

/** `activity`: the declared one (NAF), for what a site being prepared is offered. */
export function buildReport(
  site: SiteObservation,
  readOn: string,
  { place, shop, demand, rivalPages, rivalTest, test }: AuditFindings = NO_FINDINGS,
  activity: string | null = null,
): AuditReport {
  const seen: SeenHome = {
    title: site.title.trim().slice(0, QUOTE_MAX),
    description: site.metaDescription.trim().slice(0, QUOTE_MAX),
  }
  return {
    version: 2,
    siteUrl: site.siteUrl,
    readOn,
    seen,
    checks: site.state === 'open' ? auditChecks(site) : [],
    launch: site.state === 'open' ? null : { announced: site.announcement, noindex: site.robotsNoindex, words: site.wordCount, tool: toolFor(activity) },
    place: place && {
      query: place.query,
      outcome: place.outcome,
      rank: place.rank,
      resultsRead: place.resultsRead,
      readOn: place.readOn,
      own: place.own && { rating: place.own.rating, reviews: place.own.reviews },
      leaders: place.leaders.map(leaderOf),
    },
    rival: place?.competitor ? { ...leaderOf(place.competitor), pages: rivalPages, test: rivalTest } : null,
    shop: shop && {
      ...shop,
      holders: shop.holders.map(holderOf),
      rival: shop.rival && shopRivalOf(shop.rival, shop.query, rivalPages, rivalTest),
    },
    demand: place || shop ? demand : null,
    test,
  }
}

function leaderOf({ rank, name, website, rating, reviews }: RankedPlace): Leader {
  const shown = publicName(name)
  return { rank, name: shown, website: shown === null ? null : website, rating, reviews }
}

function shopRivalOf({ rank, host, url, title, products }: NonNullable<ReadShop['rival']>, query: string, pages: number | null, test: PhoneTest | null): ShopRival {
  const name = shopName(host, title)
  return { rank, name, url: name === null ? null : url, page: isPageOf(url, query), products, pages, test }
}

/** Chains, brands and media are signs, whatever first name they hold: « Yves Rocher ». */
const SIGNS: ReadonlyArray<HolderKind | null> = ['big', 'maker', 'media']

function holderOf({ rank, host, url, kind }: PageHolder): ShopHolder {
  const shown = SIGNS.includes(kind) || shopName(host, '') !== null
  return { rank, host: shown ? host : null, url: shown ? url : null, kind }
}

// ─── A stored report ─────────────────────────────────────────────────────────

const DAY = /^\d{4}-\d{2}-\d{2}$/
const WEB_ADDRESS = /^https?:\/\//

/** A report read back from the database, checked field by field; null when it is not one. */
export function readReport(value: unknown): AuditReport | null {
  if (!isRecord(value) || (value.version !== 1 && value.version !== 2)) return null
  const { siteUrl, readOn, checks } = value
  if (typeof siteUrl !== 'string' || !WEB_ADDRESS.test(siteUrl)) return null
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
  const base = { siteUrl, readOn, seen, checks: sortChecks(read) }
  if (value.version === 1) return { version: 1, ...base, launch: null, place: null, rival: null, shop: null, demand: null, test: null }

  const place = readOptional(value.place, readPlace)
  const rival = readOptional(value.rival, readRival)
  // Not in a report built before P9d.
  const demand = readOptional(value.demand ?? null, readDemand)
  const test = readOptional(value.test, readTest)
  // Not in a report built before P9f.
  const shop = readOptional(value.shop ?? null, readShop)
  // Not in a report built before P10.
  const launch = readOptional(value.launch ?? null, readLaunch)
  if (place === undefined || rival === undefined || shop === undefined || demand === undefined || test === undefined || launch === undefined) return null
  return { version: 2, ...base, launch, place, rival, shop, demand, test }
}

/** Null stays null; undefined: there is something, but not what it should be. */
function readOptional<T>(value: unknown, read: (value: Record<string, unknown>) => T | undefined): T | null | undefined {
  if (value === null) return null
  return isRecord(value) ? read(value) : undefined
}

const isFigure = (value: unknown): value is number | null => value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0)
const isMaybe = (value: unknown): value is boolean | null => value === null || typeof value === 'boolean'
const isAddress = (value: unknown): value is string => typeof value === 'string' && WEB_ADDRESS.test(value)
const isRank = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0

function readTest({ speed, accessibility, quality, seo, mainContentMs }: Record<string, unknown>): PhoneTest | undefined {
  if (!isFigure(speed) || !isFigure(accessibility) || !isFigure(quality) || !isFigure(seo) || !isFigure(mainContentMs)) return undefined
  return { speed, accessibility, quality, seo, mainContentMs }
}

function readLaunch({ announced, noindex, words, tool }: Record<string, unknown>): AuditLaunch | undefined {
  if ((announced !== null && typeof announced !== 'string') || typeof noindex !== 'boolean' || !isFigure(words) || words === null) return undefined
  if (tool !== null && !TOOL_IDS.includes(tool as ToolId)) return undefined
  return { announced, noindex, words, tool: tool as ToolId | null }
}

function readDemand({ low, high, readOn }: Record<string, unknown>): Demand | undefined {
  if (!isFigure(low) || !isFigure(high) || low === null || high === null || low > high) return undefined
  return typeof readOn === 'string' && DAY.test(readOn) ? { low, high, readOn } : undefined
}

function readLeader(value: unknown): Leader | undefined {
  if (!isRecord(value)) return undefined
  const { rank, name, website, rating, reviews } = value
  if (!isRank(rank) || !isFigure(rating) || !isFigure(reviews)) return undefined
  if (name !== null && typeof name !== 'string') return undefined
  if (website !== null && (typeof website !== 'string' || !WEB_ADDRESS.test(website))) return undefined
  return { rank, name, website, rating, reviews }
}

function readRival(value: Record<string, unknown>): AuditRival | undefined {
  const leader = readLeader(value)
  const test = readOptional(value.test, readTest)
  if (!leader || test === undefined || !isFigure(value.pages)) return undefined
  return { ...leader, pages: value.pages, test }
}

const PLACE_OUTCOMES: readonly StandingOutcome[] = ['ranked', 'unranked', 'absent', 'unsure']

function readPlace({ query, outcome, rank, resultsRead, readOn, own, leaders }: Record<string, unknown>): AuditPlace | undefined {
  if (typeof query !== 'string' || !PLACE_OUTCOMES.includes(outcome as StandingOutcome)) return undefined
  if ((outcome === 'ranked') !== isRank(rank) || !isFigure(resultsRead) || resultsRead === null) return undefined
  if (typeof readOn !== 'string' || !DAY.test(readOn) || !Array.isArray(leaders)) return undefined
  const ownFigures = readOptional(own, ({ rating, reviews }) => (isFigure(rating) && isFigure(reviews) ? { rating, reviews } : undefined))
  const readLeaders = leaders.map(readLeader)
  if (ownFigures === undefined || readLeaders.includes(undefined)) return undefined
  return { query, outcome: outcome as StandingOutcome, rank: isRank(rank) ? rank : null, resultsRead, readOn, own: ownFigures, leaders: readLeaders as Leader[] }
}

function readShelf(value: unknown): Shelf | undefined {
  if (!isRecord(value) || !isFigure(value.products) || !isMaybe(value.page)) return undefined
  return { products: value.products, page: value.page }
}

function readHolder(value: unknown): ShopHolder | undefined {
  if (!isRecord(value)) return undefined
  const { rank, host, url, kind } = value
  if (!isRank(rank) || (host !== null && typeof host !== 'string') || (url !== null && !isAddress(url))) return undefined
  return kind === null || HOLDER_KINDS.includes(kind as HolderKind) ? { rank, host, url, kind: kind as HolderKind | null } : undefined
}

function readShopRival({ rank, name, url, page, products, pages, test: tested }: Record<string, unknown>): ShopRival | undefined {
  const test = readOptional(tested, readTest)
  if (!isRank(rank) || (name !== null && typeof name !== 'string') || (url !== null && !isAddress(url)) || typeof page !== 'boolean') return undefined
  return !isFigure(products) || !isFigure(pages) || test === undefined ? undefined : { rank, name, url, page, products, pages, test }
}

function readShop({ query, rank, readOn, known, ai, holders, shelf: stored, rival: other }: Record<string, unknown>): AuditShop | undefined {
  const shelf = readShelf(stored)
  const rival = readOptional(other, readShopRival)
  if (typeof query !== 'string' || (rank !== null && !isRank(rank)) || typeof readOn !== 'string' || !DAY.test(readOn)) return undefined
  if (!isMaybe(known) || !AI_ANSWERS.includes(ai as AiAnswer) || !Array.isArray(holders) || !shelf || rival === undefined) return undefined
  const readHolders = holders.map(readHolder)
  if (readHolders.includes(undefined)) return undefined
  return { query, rank, readOn, known, ai: ai as AiAnswer, holders: readHolders as ShopHolder[], shelf, rival }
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
