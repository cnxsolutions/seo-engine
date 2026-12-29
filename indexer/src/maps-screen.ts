// ─────────────────────────────────────────────────────────────────────────────
// Google Maps, as a stranger sees it — addresses and readings, pure (F2, P9a)
// SEO Engine indexer - What the list of results says, in the order it says it.
// ─────────────────────────────────────────────────────────────────────────────
//
// A profile is recognised by its number, never by its name: every result links
// to `…!1s0x<cell>:0x<feature>…`, and that second half is the `fid` of its
// owner's screens, written in hexadecimal.

/** The contract with the engine (src/core/domain/gbp/ranking.ts). */
export type MapsOutcome = 'ok' | 'challenge' | 'failed'

export const MAPS_OUTCOMES: readonly MapsOutcome[] = ['ok', 'challenge', 'failed']

export interface Point {
  lat: number
  lng: number
}

export interface PointAnswer {
  outcome: MapsOutcome
  detail: string | null
  point: Point | null
}

/** `absent`: not among the results read, `read` says how many; `unreadable`: nothing was read, which is not a place. */
export interface Position {
  keyword: string
  outcome: 'found' | 'absent' | 'unreadable'
  rank: number | null
  read: number
  /** The first three, whoever they are. */
  leaders: string[]
}

export interface PositionsAnswer {
  outcome: MapsOutcome
  detail: string | null
  positions: Position[]
}

export interface ResultRow {
  name: string
  href: string
  sponsored: boolean
}

/** What a result says besides, as the page writes it. */
export interface PlaceRow extends ResultRow {
  /** « 4,9 étoiles 38 avis », or « 4,9 étoiles » where Google keeps the count to itself. */
  stars: string | null
  website: string | null
  text: string
}

/** One establishment of a search (P9a), adverts and duplicates left out: its index is its rank. */
export interface Place {
  feature: string
  name: string
  rating: number | null
  /** Null: Google did not show it, which is not « none ». */
  reviews: number | null
  website: string | null
  /** Ten digits: « 0612345678 ». */
  phone: string | null
}

export interface PlacesAnswer {
  outcome: MapsOutcome | 'unreadable'
  detail: string | null
  /** Empty with `ok`: Maps knows nothing by that name. */
  places: Place[]
}

/** Two searches in one go keep Chrome under a minute: whoever waits for it gets it. */
export const MAX_KEYWORDS_PER_CALL = 2
export const MAX_KEYWORD_LENGTH = 80
const MAX_PLACE_LENGTH = 120
const LEADERS = 3

const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 1 && value.length <= max && !/[\p{Cc}]/u.test(value)

export const isPlace = (value: unknown): value is string => isText(value, MAX_PLACE_LENGTH)

/** A trade and its town, or the name of a company and its town. */
export const isQuery = (value: unknown): value is string => isText(value, MAX_PLACE_LENGTH)

export const isKeywordList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length >= 1 && value.length <= MAX_KEYWORDS_PER_CALL && value.every((keyword) => isText(keyword, MAX_KEYWORD_LENGTH))

export function isPoint(value: unknown): value is Point {
  if (typeof value !== 'object' || value === null) return false
  const { lat, lng } = value as Partial<Record<'lat' | 'lng', unknown>>
  return typeof lat === 'number' && typeof lng === 'number' && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
}

export const placeAddress = (place: string): string => `https://www.google.com/maps/search/${encodeURIComponent(place.trim())}?hl=fr`

/** 13z shows a town and its first ring: what someone looking from its centre sees. */
export const searchAddress = (keyword: string, { lat, lng }: Point): string =>
  `https://www.google.com/maps/search/${encodeURIComponent(keyword.trim())}/@${lat.toFixed(6)},${lng.toFixed(6)},13z?hl=fr`

/** The town itself (`!3d…!4d…`), else the middle of the map Google framed around it. */
export function readPoint(url: string): Point | null {
  const found = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(url) ?? /\/@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(url)
  if (!found) return null
  const point = { lat: Number(found[1]), lng: Number(found[2]) }
  return isPoint(point) ? point : null
}

/** The number of a place in its Maps address, in decimal like the owner's screens write it. */
export function featureOf(href: string): string | null {
  const hex = /0x[0-9a-f]+(?::|%3a)(0x[0-9a-f]+)/i.exec(href)?.[1]
  return hex ? BigInt(hex).toString() : null
}

/** Adverts are paid places: they are not ranks, and do not push anyone down. */
function rankedRows<Row extends ResultRow>(rows: readonly Row[]): Array<Row & { feature: string }> {
  const ranked = new Map<string, Row & { feature: string }>()
  for (const row of rows) {
    const feature = featureOf(row.href)
    if (!row.sponsored && feature && !ranked.has(feature)) ranked.set(feature, { ...row, feature })
  }
  return [...ranked.values()]
}

export function readPosition(keyword: string, rows: readonly ResultRow[], feature: string): Position {
  const ranked = rankedRows(rows)
  if (ranked.length === 0) return unreadable(keyword)
  const index = ranked.findIndex((result) => result.feature === feature)
  return {
    keyword, outcome: index === -1 ? 'absent' : 'found', rank: index === -1 ? null : index + 1, read: ranked.length,
    leaders: ranked.slice(0, LEADERS).map(({ name }) => name.slice(0, 120)),
  }
}

export const unreadable = (keyword: string): Position => ({ keyword, outcome: 'unreadable', rank: null, read: 0, leaders: [] })

// ─── The establishments of a search (P9a) ────────────────────────────────────

const STARS = /^(\d)[.,](\d)\s*(?:étoiles?|stars?)(?:\s+(\d[\d\s.,]*)\s*(?:avis|reviews?))?/iu
/** « Aucun avis » is a fact; a card that says nothing is not. */
const NO_REVIEW = /aucun avis|no reviews/i
const FRENCH_PHONE = /(?<![\d.])(?:\+33[\s.]?|0)([1-9])((?:[\s.]?\d{2}){4})(?!\d)/

function readStars(stars: string | null, text: string): Pick<Place, 'rating' | 'reviews'> {
  const found = STARS.exec(stars ?? '')
  if (!found) return { rating: null, reviews: NO_REVIEW.test(text) ? 0 : null }
  const count = found[3]?.replace(/\D/g, '')
  return { rating: Number(`${found[1]}.${found[2]}`), reviews: count ? Number(count) : null }
}

/** Only an address of the web: an advert's or Google's own link leads elsewhere. */
function readWebsite(href: string | null): string | null {
  if (!href || href.length > 2_000 || !URL.canParse(href)) return null
  const { protocol, hostname } = new URL(href)
  return /^https?:$/.test(protocol) && !/(^|\.)google\.[a-z.]+$/.test(hostname) ? href : null
}

export function readPlaces(rows: readonly PlaceRow[]): Place[] {
  return rankedRows(rows).map(({ feature, name, stars, website, text }) => {
    const phone = FRENCH_PHONE.exec(text)
    return { feature, name: name.slice(0, 200), ...readStars(stars, text), website: readWebsite(website), phone: phone && `0${phone[1]}${phone[2].replace(/\D/g, '')}` }
  })
}

export const CONSENT_HOST = 'consent.google.com'
export const REFUSE_COOKIES = /tout refuser|reject all/i
export const END_OF_LIST = /arrivé[^.]{0,20} à la fin de la liste|reached the end of the list/i
export const NOTHING_FOUND = /impossible de trouver .{1,160} dans google maps|google maps can['’]t find/i

/** Google's « unusual traffic » page has its own address. */
export const isTrafficCheck = (url: string): boolean => /^https:\/\/(www\.)?google\.[a-z.]+\/sorry\//.test(url)
