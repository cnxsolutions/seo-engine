// ─────────────────────────────────────────────────────────────────────────────
// What the screens of a Google profile say — pure (F1, FIC-1, FIC-2)
// SEO Engine indexer - Rows, stars, figures and « il y a 2 jours », in values.
// ─────────────────────────────────────────────────────────────────────────────
//
// Every screen is asked in French (`hl=fr`) and still read in both languages:
// Google has answered in the account's own before. The wordings are those of the
// F0 trial (26/12/2026).
//
// A figure Google does not show is `null`, never 0: a screen that changed must
// not read like a profile nobody looks at.

/** The contract with the engine (src/core/domain/gbp/browser.ts). */
export type ProfileOutcome = 'ok' | 'no_access' | 'login_required' | 'challenge' | 'failed'

export const PROFILE_OUTCOMES: readonly ProfileOutcome[] = ['ok', 'no_access', 'login_required', 'challenge', 'failed']

export interface ListedProfile {
  /** Its number in the addresses of its screens. */
  listing: string
  /** Its number on Google Maps (`fid`): how a result list names it. */
  feature: string
  name: string
  address: string | null
  verified: boolean
}

export interface ProfileReview {
  key: string
  author: string | null
  rating: number
  text: string | null
  /** The day, « 2026-12-24 »: exact beyond a year, estimated from « il y a 5 semaines » before. */
  reviewedOn: string | null
  replied: boolean
}

export interface Figure {
  value: number
  /** Percent, against the same period a year before, as Google shows it. */
  change: number | null
}

export interface SearchTerm {
  term: string
  count: number
  /** « < 15 »: Google only gives the ceiling. */
  under: boolean
}

export interface ProfileReading {
  rating: number | null
  reviewCount: number | null
  reviews: ProfileReview[]
  /** First and last month covered: « 2026-07 ». */
  period: { from: string; to: string } | null
  views: Figure | null
  interactions: Figure | null
  calls: number | null
  directions: number | null
  websiteClicks: number | null
  months: Array<{ month: string; interactions: number }>
  searches: SearchTerm[]
  searchesTotal: number | null
}

export interface ListAnswer {
  outcome: ProfileOutcome
  detail: string | null
  profiles: ListedProfile[]
}

export interface ReadingAnswer {
  outcome: ProfileOutcome
  detail: string | null
  reading: ProfileReading | null
}

// ─── Addresses ───────────────────────────────────────────────────────────────

export const LISTINGS_HOME = 'https://business.google.com/locations?hl=fr'

const screenOf = (listing: string, path: string) => `https://www.google.com/local/business/${listing}/${path}?hl=fr`
export const reviewsScreen = (listing: string) => screenOf(listing, 'customers/reviews')
export const performanceScreen = (listing: string) => screenOf(listing, 'promote/performance')

export const isListing = (value: unknown): value is string => typeof value === 'string' && /^\d{5,25}$/.test(value)

// ─── Labels ──────────────────────────────────────────────────────────────────

export const NO_ACCESS = /vous n['’]avez pas accès à la fiche|you don['’]t have access to this/i
/** Google keeps the figures of a profile it has not verified to itself. */
export const NOT_VERIFIED = /faites valider votre fiche|verify your (business )?profile|get verified/i
export const NEXT_PAGE = /^(suivant|next|page suivante|next page)$/i
export const ENGAGEMENT_TAB = /^\s*engagements?\s*$/i
export const SEARCHES_TAB = /^\s*(tendances de recherche|search trends)\s*$/i

const VERIFIED = /^(validée?|verified)$/i
const VIEWS = /^(vues|views)$/i
const INTERACTIONS = /^(interactions)$/i
const CALLS = /^(appels|calls)$/i
const DIRECTIONS = /^(itinéraires?|directions)$/i
const WEBSITE = /^(clics vers le site web|website clicks)$/i
const ALL_INTERACTIONS = /^(toutes les interactions|all interactions)$/i

// ─── Numbers ─────────────────────────────────────────────────────────────────

const THIN_SPACES = /[\u00a0\u202f\u2009]/g
const tidy = (text: string) => text.replace(THIN_SPACES, ' ').replace(/\s+/g, ' ').trim()

export interface ReadNumber {
  value: number
  /** « 3 k »: rounded by Google, another screen has the exact figure. */
  rounded: boolean
}

/** « 7 335 », « 7,335 », « 3 k », « 2,4 k ». Anything else is not a count. */
export function readNumber(text: string): ReadNumber | null {
  const clean = tidy(text)
  if (/^\d{1,3}(?:[ ,.]\d{3})*$|^\d+$/.test(clean)) return { value: Number(clean.replace(/[ ,.]/g, '')), rounded: false }
  const short = /^(\d+(?:[.,]\d+)?) ?(k|m)$/i.exec(clean)
  if (!short) return null
  return { value: Math.round(Number(short[1].replace(',', '.')) * (short[2].toLowerCase() === 'k' ? 1_000 : 1_000_000)), rounded: true }
}

/** « 4.5 étoile(s) sur 5 », « 4.5 out of 5 stars ». */
export function readStars(label: string | null): number | null {
  const found = /(\d(?:[.,]\d)?)\s*(?:étoile\(s\) sur|étoiles? sur|out of)\s*5/i.exec(tidy(label ?? ''))
  if (!found) return null
  const stars = Number(found[1].replace(',', '.'))
  return stars >= 1 && stars <= 5 ? stars : null
}

const DAYS_IN: ReadonlyArray<[RegExp, number]> = [
  [/^(min|h|heure|hour|s$|sec|instant)/, 0],
  [/^(jour|day)/, 1],
  [/^(semaine|week)/, 7],
  [/^(mois|month)/, 30],
  [/^(an|année|year)/, 365],
]

const AGO = /il y a\s+(\d+|une?)\s+([a-zéû]+)|(\d+|an?)\s+([a-z]+)\s+ago|\b(hier|yesterday)\b|(aujourd['’]hui|today|à l['’]instant|just now)/i
const DAY_FIRST = /\b(\d{1,2})(?:er)?\s+([a-zéû]+)\.?\s+(\d{4})\b/i
const MONTH_FIRST = /\b([a-z]+)\.?\s+(\d{1,2}),\s+(\d{4})\b/i

/** « Il y a 2 jours », « 20 déc. 2025 » → a day of the calendar, counted from `today` (« 2026-12-26 »). */
export function readDay(text: string | null, today: string): string | null {
  const clean = tidy(text ?? '')
  const [, day, name, year] = DAY_FIRST.exec(clean) ?? []
  const [, englishName, englishDay, englishYear] = MONTH_FIRST.exec(clean) ?? []
  const month = monthOf(name ?? englishName ?? '', year ?? englishYear ?? '')
  if (month) return `${month}-${(day ?? englishDay).padStart(2, '0')}`

  const ago = daysAgo(clean.toLowerCase())
  if (ago === null) return null
  const date = new Date(`${today}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - ago)
  return date.toISOString().slice(0, 10)
}

function daysAgo(text: string): number | null {
  const found = AGO.exec(text)
  if (!found) return null
  if (found[5]) return 1
  if (found[6]) return 0
  const count = Number(found[1] ?? found[3])
  const days = DAYS_IN.find(([unit]) => unit.test(found[2] ?? found[4]))?.[1]
  return days === undefined ? null : (Number.isNaN(count) ? 1 : count) * days
}

// ─── The list of profiles ────────────────────────────────────────────────────

/** A row of the list as the page holds it (profile-dom.ts). */
export interface ListRow {
  href: string
  name: string
  address: string
  status: string
}

export function readListRow({ href, name, address, status }: ListRow): ListedProfile | null {
  const found = /\/n\/(\d{5,25})\/profile\?(?:.*&)?fid=(\d{5,25})(?:&|$)/.exec(href)
  if (!found || !tidy(name)) return null
  return { listing: found[1], feature: found[2], name: tidy(name).slice(0, 200), address: tidy(address).slice(0, 300) || null, verified: VERIFIED.test(tidy(status)) }
}

// ─── The reviews ─────────────────────────────────────────────────────────────

export interface ReviewBlock {
  key: string
  author: string
  stars: string | null
  when: string
  text: string
  /** The screen still offers to answer it. */
  canReply: boolean
}

export function readReview({ key, author, stars, when, text, canReply }: ReviewBlock, today: string): ProfileReview | null {
  const rating = readStars(stars)
  if (!key || rating === null) return null
  return {
    key: key.slice(0, 300),
    author: tidy(author).slice(0, 120) || null,
    rating: Math.round(rating),
    text: tidy(text).slice(0, 2_000) || null,
    reviewedOn: readDay(when, today),
    replied: !canReply,
  }
}

// ─── The figures ─────────────────────────────────────────────────────────────

const MONTHS: ReadonlyArray<RegExp> = [
  /^jan/, /^(fév|fev|feb)/, /^mar/, /^(avr|apr)/, /^(mai|may)/, /^(juin|jun)/, /^(juil|jul)/, /^(ao[uû]|aug)/, /^sep/, /^oct/, /^nov/, /^(déc|dec)/,
]

function monthOf(name: string, year: string): string | null {
  const index = MONTHS.findIndex((month) => month.test(name.toLowerCase()))
  return index < 0 ? null : `${year}-${String(index + 1).padStart(2, '0')}`
}

const linesOf = (text: string) => text.split('\n').map((line) => line.replace(THIN_SPACES, ' ').trim()).filter(Boolean)

/** « juil. 2026 – déc. 2026 », « Jul 2026–Dec 2026 ». */
export function readPeriod(text: string): ProfileReading['period'] {
  for (const line of linesOf(text)) {
    const found = /^([a-zéû]+)\.?(?: (\d{4}))? ?[–—-] ?([a-zéû]+)\.? (\d{4})$/i.exec(line)
    if (!found) continue
    const from = monthOf(found[1], found[2] ?? found[4])
    const to = monthOf(found[3], found[4])
    if (from && to) return { from, to }
  }
  return null
}

/** The first count written right under this label; the change against last year follows it when Google has one. */
function figureUnder(lines: readonly string[], label: RegExp): (ReadNumber & { change: number | null }) | null {
  for (const [index, line] of lines.entries()) {
    if (!label.test(line)) continue
    const count = readNumber(lines[index + 1] ?? '')
    if (count) return { ...count, change: changeAt(lines, index + 2) }
  }
  return null
}

function changeAt(lines: readonly string[], index: number): number | null {
  const trend = /^trending_(up|down|flat)$/.exec(lines[index] ?? '')?.[1]
  const percent = /^[+−-]?(\d+(?:[ ,.]\d+)*) ?%$/.exec(lines[index + 1] ?? '')
  if (!trend || !percent) return null
  const value = Number(percent[1].replace(/ /g, '').replace(',', '.'))
  if (!Number.isFinite(value)) return null
  return trend === 'down' ? -value : value
}

const asFigure = (figure: ReturnType<typeof figureUnder>): Figure | null => figure && { value: figure.value, change: figure.change }

export function readOverview(text: string): Pick<ProfileReading, 'period' | 'views' | 'interactions'> {
  const lines = linesOf(text)
  return { period: readPeriod(text), views: asFigure(figureUnder(lines, VIEWS)), interactions: asFigure(figureUnder(lines, INTERACTIONS)) }
}

export interface Engagement {
  months: ProfileReading['months']
  calls: ReadNumber | null
  directions: ReadNumber | null
  websiteClicks: ReadNumber | null
}

export function readEngagement(text: string): Engagement {
  const lines = linesOf(text)
  // The tabs come first, one under the other; the figures are under the second « Toutes les interactions ».
  const summary = lines.slice(lines.findLastIndex((line) => ALL_INTERACTIONS.test(line)))
  return {
    months: lines.flatMap((line) => {
      const found = /^([a-zéû]+)\.? (\d{4})\t(.+)$/i.exec(line)
      const month = found && monthOf(found[1], found[2])
      const count = found && readNumber(found[3])
      return month && count ? [{ month, interactions: count.value }] : []
    }),
    calls: figureUnder(summary, CALLS),
    directions: figureUnder(summary, DIRECTIONS),
    websiteClicks: figureUnder(summary, WEBSITE),
  }
}

/** The figure at the head of the engagement tab, once one kind of interaction is picked: never rounded there. */
export function readHeadFigure(text: string): number | null {
  const lines = linesOf(text)
  const tabs = lines.findIndex((line) => WEBSITE.test(line))
  const count = tabs < 0 ? null : readNumber(lines[tabs + 1] ?? '')
  return count && !count.rounded ? count.value : null
}

const SEARCHES_SHOWN = /recherches? (?:ont|a) affiché votre fiche|search(?:es)? (?:showed|triggered)|people searched/i
const END_OF_SEARCHES = /^(plus de commentaires|principales recommandations|more feedback|see more|top recommendations)$/i
const ASIDE = /^(trending_\w+|[+−-]?\d+(?:[ ,.]\d+)* ?%|par rapport à .*|vs\.? .*|(?:moins de|less than|fewer than) \d+)$/i

export function readSearches(text: string): Pick<ProfileReading, 'searches' | 'searchesTotal'> {
  const lines = linesOf(text)
  const head = lines.findIndex((line) => SEARCHES_SHOWN.test(line))
  if (head < 0) return { searches: [], searchesTotal: null }
  const total = readNumber(/^(\d[\d ,.]*)/.exec(lines[head])?.[1] ?? '')

  const rest: string[] = []
  for (const line of lines.slice(head + 1)) {
    if (END_OF_SEARCHES.test(line)) break
    if (!SEARCHES_SHOWN.test(line) && !ASIDE.test(line)) rest.push(line)
  }
  const searches: SearchTerm[] = []
  for (let index = 0; index + 1 < rest.length; index += 2) {
    const under = /^<\s*/.test(rest[index + 1])
    const count = readNumber(rest[index + 1].replace(/^<\s*/, ''))
    // Two lines that are not « a search, its count »: the screen changed, what follows cannot be trusted.
    if (!count) break
    searches.push({ term: rest[index].slice(0, 200), count: count.value, under })
  }
  return { searches, searchesTotal: total?.value ?? null }
}
