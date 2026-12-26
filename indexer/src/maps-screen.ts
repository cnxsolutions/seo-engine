// ─────────────────────────────────────────────────────────────────────────────
// Google Maps, as a stranger sees it — addresses and readings, pure (F2)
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

/** Two searches in one go keep Chrome under a minute: whoever waits for it gets it. */
export const MAX_KEYWORDS_PER_CALL = 2
export const MAX_KEYWORD_LENGTH = 80
const MAX_PLACE_LENGTH = 120
const LEADERS = 3

const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 1 && value.length <= max && !/[\p{Cc}]/u.test(value)

export const isPlace = (value: unknown): value is string => isText(value, MAX_PLACE_LENGTH)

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
export function readPosition(keyword: string, rows: readonly ResultRow[], feature: string): Position {
  const ranked: Array<{ name: string; feature: string }> = []
  const seen = new Set<string>()
  for (const { name, href, sponsored } of rows) {
    const id = featureOf(href)
    if (sponsored || !id || seen.has(id)) continue
    seen.add(id)
    ranked.push({ name, feature: id })
  }
  if (ranked.length === 0) return unreadable(keyword)
  const index = ranked.findIndex((result) => result.feature === feature)
  return {
    keyword, outcome: index === -1 ? 'absent' : 'found', rank: index === -1 ? null : index + 1, read: ranked.length,
    leaders: ranked.slice(0, LEADERS).map(({ name }) => name.slice(0, 120)),
  }
}

export const unreadable = (keyword: string): Position => ({ keyword, outcome: 'unreadable', rank: null, read: 0, leaders: [] })

export const CONSENT_HOST = 'consent.google.com'
export const REFUSE_COOKIES = /tout refuser|reject all/i
export const END_OF_LIST = /arrivé[^.]{0,20} à la fin de la liste|reached the end of the list/i
export const NOTHING_FOUND = /impossible de trouver .{1,160} dans google maps|google maps can['’]t find/i

/** Google's « unusual traffic » page has its own address. */
export const isTrafficCheck = (url: string): boolean => /^https:\/\/(www\.)?google\.[a-z.]+\/sorry\//.test(url)
