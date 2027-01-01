// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — where a prospect stands on Google Maps, and who is first
// docs/cadrage-leads.md § P9, rules A1 to A4 and A9 (P9a)
// ─────────────────────────────────────────────────────────────────────────────
//
// What the prospect sells and where is read ON ITS SITE, never from its NAF
// code: a model reads, this checks that the words are really there (A1). Then
// « plombier Brest », as a customer types it, says who is first (A2) and where
// the prospect is.
//
// A profile is the prospect's by its telephone or its site, never by its name
// (A3): a new company often bears the name of an older one. And « absent » is a
// heavy word (A4): said only when enough of the list could be told apart, its
// name finds nothing either, and no profile bears that name.
//
// Everything here comes from strangers' pages: matched, never trusted (R13).
//
// Pure: no network, no database, no model.

import { normalizeForMatch } from '@/src/core/domain/text/text-utils'
import { isDirectoryHost } from '@/src/core/domain/serp/form'
import { companyNameWords, nameAppearsIn } from './domains'
import type { Selling } from './shop'
import { isSocialPage, siteHost } from './site'

// ─── What the site says it does (A1) ─────────────────────────────────────────

/**
 * `local`: customers near it look for it; `shop`: they order its products on its
 * site (P9f); `online`: they are anywhere; `agency`: it sells what CNX sells (A9).
 */
export type Audience = 'local' | 'shop' | 'online' | 'agency'
export const AUDIENCES: readonly Audience[] = ['local', 'shop', 'online', 'agency']

/** What the model read; `quote` is the passage it read the trade in. */
export interface ReadBusiness {
  audience: Audience
  trade: string | null
  quote: string | null
  town: string | null
  /** What a shop sells, as a customer types it, and whether it can be bought: checked by `sortShop` (shop.ts). */
  products: string[]
  selling: Selling | null
}

export interface Business {
  audience: Audience
  /** As a customer types it: « plombier », « expert-comptable ». */
  trade: string | null
  town: string | null
}

const TRADE_MAX_WORDS = 4
const TRADE_MAX_CHARS = 40
const TOWN_MAX_CHARS = 60
/** Letters, spaces, hyphens and apostrophes: what goes into a search is a trade or a town, nothing else. */
const PLAIN_WORDS = /^\p{L}[\p{L} '’-]*$/u
/** « couvreur » is read in « travaux de couverture », « plombier » in « plomberie ». */
const SAME_FAMILY_LETTERS = 4
const LINK_WORDS = new Set(['de', 'du', 'des', 'd', 'la', 'le', 'les', 'l', 'et', 'en', 'a', 'au', 'aux', 'sur', 'pour'])

const plain = (value: string | null, max: number): string | null => {
  const text = value?.trim().replace(/\s+/g, ' ') ?? ''
  return text.length > 1 && text.length <= max && PLAIN_WORDS.test(text) ? text : null
}

const sameFamily = (a: string, b: string): boolean => a === b || (Math.min(a.length, b.length) >= SAME_FAMILY_LETTERS && a.slice(0, SAME_FAMILY_LETTERS) === b.slice(0, SAME_FAMILY_LETTERS))

/** Keeps of the model's reading only what the site really says: the rest becomes null, never a guess. */
export function checkBusiness(read: ReadBusiness, siteText: string): Business {
  const site = ` ${normalizeForMatch(siteText)} `
  const says = (words: string) => words !== '' && site.includes(` ${words} `)

  const quote = normalizeForMatch(read.quote ?? '')
  const quoted = quote.split(' ')
  const trade = plain(read.trade, TRADE_MAX_CHARS)
  const tradeWords = normalizeForMatch(trade ?? '').split(' ').filter((word) => word && !LINK_WORDS.has(word))
  const tradeRead = says(quote) && tradeWords.length > 0 && tradeWords.length <= TRADE_MAX_WORDS && tradeWords.every((word) => quoted.some((other) => sameFamily(word, other)))

  const town = plain(read.town, TOWN_MAX_CHARS)
  return { audience: read.audience, trade: trade && tradeRead ? trade.toLowerCase() : null, town: town && says(normalizeForMatch(town)) ? town : null }
}

export const tradeQuery = (trade: string, town: string): string => `${trade} ${town}`

/** Its name without the legal form; null when nothing is left to look for. */
export function nameQuery(name: string, town: string): string | null {
  const words = companyNameWords(name).join(' ')
  return words.length > 2 ? `${words} ${town}` : null
}

// ─── Where it stands (A2 to A4) ──────────────────────────────────────────────

/** An establishment as Google Maps shows it (indexer/src/maps-screen.ts). */
export interface Place {
  feature: string
  name: string
  rating: number | null
  /** Null: Google did not show it, which is not « none ». */
  reviews: number | null
  website: string | null
  phone: string | null
}

export type SeenPlace = Pick<Place, 'name' | 'rating' | 'reviews' | 'website'>

export interface RankedPlace extends SeenPlace {
  rank: number
}

export interface Competitor extends RankedPlace {
  website: string
}

/**
 * `ranked`: among the results; `unranked`: it has a profile, but not among them;
 * `absent`: no profile of its own, neither in the list nor by its name;
 * `unsure`: not seen, but too little was read, or a profile bears its name.
 */
export type StandingOutcome = 'ranked' | 'unranked' | 'absent' | 'unsure'

export interface Standing {
  outcome: StandingOutcome
  rank: number | null
  resultsRead: number
  own: SeenPlace | null
  competitor: Competitor | null
  /** The first ones a customer sees, the prospect excluded. */
  leaders: RankedPlace[]
}

/** How the prospect is recognised: the hosts of its site, the numbers it shows. Its name only makes one doubt. */
export interface Identity {
  name: string
  hosts: readonly string[]
  phones: readonly string[]
}

/** Results with a site or a telephone: with fewer, a list says nothing of who is not in it (A4). */
export const MIN_RESULTS_FOR_ABSENCE = 20

/** Google shows three establishments above its results: those are the ones worth naming. */
export const LEADERS = 3

const hostOf = (website: string | null): string | null => (website && URL.canParse(website) ? siteHost(new URL(website).hostname) : null)

/** When the tool looks, in minutes of the Paris day: open hours, Chrome free (lib/scheduler/cron.ts). */
export const STANDING_PASSES: readonly number[] = [13 * 60 + 20, 18 * 60 + 10]
/** Prospects searched for on Maps per pass: two searches each at most. */
export const PLACED_PER_PASS = 5

const isTheirs = (place: Place, { hosts, phones }: Identity): boolean => {
  const host = hostOf(place.website)
  return (host !== null && hosts.includes(host)) || (place.phone !== null && phones.includes(place.phone))
}

const seen = ({ name, rating, reviews, website }: Place): SeenPlace => ({ name, rating, reviews, website })

export const isListed = (results: readonly Place[], identity: Identity): boolean => results.some((place) => isTheirs(place, identity))

/** `byName`: what its own name finds; null when it was not looked for, or could not be read. */
export function standingOf(results: readonly Place[], byName: readonly Place[] | null, identity: Identity): Standing {
  const named = byName?.find((place) => isTheirs(place, identity))
  // The list of a restaurant shows neither site nor telephone: found by its name, it is then placed by its number.
  const index = results.findIndex((place) => isTheirs(place, identity) || place.feature === named?.feature)
  const own = named ?? results[index] ?? null
  return {
    outcome: index >= 0 ? 'ranked' : unseenOutcome(results, byName, own, identity),
    rank: index >= 0 ? index + 1 : null,
    resultsRead: results.length,
    own: own && seen(own),
    competitor: firstCompetitor(results, identity),
    leaders: results
      .map((place, at) => ({ ...seen(place), rank: at + 1 }))
      .filter((_, at) => at !== index)
      .slice(0, LEADERS),
  }
}

/** Not in the list, which is not « absent » yet. */
function unseenOutcome(results: readonly Place[], byName: readonly Place[] | null, own: Place | null, { name }: Identity): StandingOutcome {
  if (own) return results.length >= MIN_RESULTS_FOR_ABSENCE ? 'unranked' : 'unsure'
  const known = results.filter(({ website, phone }) => website !== null || phone !== null).length
  if (!byName || known < MIN_RESULTS_FOR_ABSENCE) return 'unsure'
  return [...results, ...byName].some((place) => nameAppearsIn(place.name, name, null)) ? 'unsure' : 'absent'
}

/** The first with a site of its own: a page on a social network or in a directory cannot be compared with one. */
function firstCompetitor(results: readonly Place[], identity: Identity): Competitor | null {
  for (const [index, place] of results.entries()) {
    const host = hostOf(place.website)
    if (!place.website || !host || isSocialPage(host) || isDirectoryHost(host) || isTheirs(place, identity)) continue
    return { ...seen(place), website: place.website, rank: index + 1 }
  }
  return null
}
