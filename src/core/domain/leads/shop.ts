// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — an online shop, and the first page of Google for what it sells
// docs/cadrage-leads.md § P9f, rules B1 to B8, B10 (F1)
// ─────────────────────────────────────────────────────────────────────────────
//
// Nobody looks for an online shop by town: its customers type a product. The
// product is two to four words read ON ITS SITE (B1), and people must look for it:
// Google suggests at least one longer search from it.
//
// Its rival is the first SPECIALISED shop of the page (B2). A big chain, a
// marketplace or the brand itself is named among those who hold the page (B3),
// never compared: beating Amazon is not what CNX sells. No model can undo the
// lists below.
//
// A site is recognised by its host, never by a text: an address can hold the
// very words of another shop's name.
//
// Pure: no network, no database, no model.

import { knownHostKind, type KnownHostKind } from '@/src/core/domain/serp/form'
import { FRENCH_STOPWORDS, normalizeForMatch } from '@/src/core/domain/text/text-utils'
import { publicName } from './person-name'
import { siteHost } from './site'

// ─── What it sells (B1, B8) ──────────────────────────────────────────────────

/** `preorder`: nothing can be bought yet; `resellers`: it sells to other shops. */
export type Selling = 'open' | 'preorder' | 'resellers'
export const SELLINGS: readonly Selling[] = ['open', 'preorder', 'resellers']

export const MAX_PRODUCTS = 3
const PRODUCT_WORDS = { min: 2, max: 4 }
const PRODUCT_MAX_CHARS = 60
/** Letters, digits, spaces, hyphens and apostrophes: what goes into a search is a product, nothing else. */
const PLAIN_PRODUCT = /^[\p{L}\d][\p{L}\d '’-]*$/u
const LINK_WORDS = new Set(['de', 'du', 'des', 'd', 'la', 'le', 'les', 'l', 'et', 'en', 'a', 'au', 'aux', 'pour'])

/** « personnalisées » and « personnalisé » are one word; « chat » and « château » are not. */
export const wordStem = (word: string): string => (word.length > 3 ? word.replace(/(?:es|s|x|e)+$/, '') : word)

/** What counts in a product's name: « bottes de pressothérapie » is two words. */
export const productWords = (text: string): string[] => normalizeForMatch(text).split(' ').filter((word) => word && !LINK_WORDS.has(word))
const stemsOf = (text: string): Set<string> => new Set(productWords(text).map(wordStem))
const holdsAll = (stems: ReadonlySet<string>, words: readonly string[]): boolean => words.every((word) => stems.has(wordStem(word)))

/** Of the products a model read, those whose every word is on the site, each once, in its order. */
export function productsOnSite(read: readonly string[], siteText: string): string[] {
  const site = stemsOf(siteText)
  const kept = new Map<string, string>()
  for (const raw of read) {
    const product = raw.trim().replace(/\s+/g, ' ').toLowerCase()
    const words = productWords(product)
    if (product.length > PRODUCT_MAX_CHARS || !PLAIN_PRODUCT.test(product)) continue
    if (words.length < PRODUCT_WORDS.min || words.length > PRODUCT_WORDS.max || !holdsAll(site, words)) continue
    const key = words.map(wordStem).join(' ')
    if (!kept.has(key)) kept.set(key, product)
  }
  return [...kept.values()].slice(0, MAX_PRODUCTS)
}

const FRENCH_WORDS = new Set('le la les des une est et pour dans avec sur vous votre vos nos notre nous qui que par plus ce cette sont'.split(' '))
const ENGLISH_WORDS = new Set('the and of for with you your our we is are to from this that by on in at it be'.split(' '))

const countOf = (words: readonly string[], set: ReadonlySet<string>): number => words.filter((word) => set.has(word)).length

/** Told by its small words. A text too short to tell is taken for French: the .fr names are read first. */
export function isFrench(text: string): boolean {
  const words = normalizeForMatch(text).split(' ')
  return countOf(words, FRENCH_WORDS) >= countOf(words, ENGLISH_WORDS)
}

export type ShopSorting = { outcome: 'waiting'; products: string[] } | { outcome: 'preorder' | 'foreign' | 'wholesale' | 'no_product'; products: string[] }

/** What to search for, or why there is nothing to (B8). */
export function sortShop(read: { products: readonly string[]; selling: Selling | null }, siteText: string): ShopSorting {
  const products = productsOnSite(read.products, siteText)
  if (read.selling === 'resellers') return { outcome: 'wholesale', products }
  if (read.selling === 'preorder') return { outcome: 'preorder', products }
  if (!isFrench(siteText)) return { outcome: 'foreign', products }
  return { outcome: products.length > 0 ? 'waiting' : 'no_product', products }
}

// ─── What people type (B1, B4) ───────────────────────────────────────────────

/**
 * The product, then without its last words: a site says « semelle rehaussante
 * invisible » where people type « semelle rehaussante ». Never under two words.
 */
export function formsOf(product: string): string[] {
  const words = product.split(' ')
  const forms: string[] = []
  for (let length = words.length; length > 0; length--) {
    const form = words.slice(0, length).join(' ')
    if (productWords(form).length < PRODUCT_WORDS.min) break
    // « jeu entre » says nothing « jeu » does not.
    const last = normalizeForMatch(words[length - 1])
    if (!LINK_WORDS.has(last) && !FRENCH_STOPWORDS.has(last)) forms.push(form)
  }
  return forms
}

/** The longer searches Google suggests that hold every word of the product, in its order. */
export function variantsOf(product: string, suggestions: readonly string[]): string[] {
  const words = productWords(product)
  return suggestions.filter((suggestion) => {
    const stems = stemsOf(suggestion)
    return stems.size > words.length && holdsAll(stems, words)
  })
}

/** A more precise search the shop answers too: every word of it is on the site. */
export const preciserSearch = (variants: readonly string[], siteText: string): string | null => productsOnSite(variants, siteText)[0] ?? null

// ─── Who holds the first page (B2, B3) ───────────────────────────────────────

/**
 * `specialist`: its main trade is this product; `generalist`: a shop that sells it
 * among many others; `big`: chain, marketplace, comparison site; `maker`: the
 * brand; `media`: guide, forum, video, social network, directory.
 */
export type HolderKind = 'specialist' | 'generalist' | 'big' | 'maker' | 'media' | 'other'
export const HOLDER_KINDS: readonly HolderKind[] = ['specialist', 'generalist', 'big', 'maker', 'media', 'other']

export interface PageHolder {
  rank: number
  host: string
  url: string
  /** Null: its site could not be read. */
  kind: HolderKind | null
}

/** Besides the hosts the page shapes already know (serp/form.ts): chains, marketplaces and comparison sites, whatever their extension. */
const BIG_NAMES = new Set(
  (
    'amazon ebay aliexpress alibaba temu shein etsy vinted rakuten cdiscount fnac darty boulanger zalando asos veepee showroomprive laredoute la-redoute ' +
    'auchan carrefour leclerc intermarche lidl aldi monoprix casino but conforama ikea maisonsdumonde maisons-du-monde alinea gifi action centrakor stokomani lafoirfouille ' +
    'leroymerlin castorama bricodepot bricomarche mr-bricolage manomano jardiland truffaut gammvert botanic ' +
    'sephora nocibe marionnaud yves-rocher adopt parapharmacie-lafayette pharma-gdd newpharma notino lookfantastic ' +
    'decathlon intersport go-sport sport2000 footlocker courir jdsports nike adidas ' +
    'micromania joueclub kingjouet king-jouet lagranderecre cultura smythstoys philibertnet ' +
    'oscaro norauto feuvert mister-auto autodoc carter-cash ' +
    'zooplus maxizoo animalis wanimo ' +
    'galerieslafayette printemps kiabi celio gemo chaussea lahalle eram spartoo sarenza ' +
    'idealo ledenicheur kelkoo leguide twenga shopping dealabs trustpilot avis-verifies'
  ).split(' '),
)

/** Brands met on the first pages of the trial, or as common: a shop is not compared with the maker of what it sells. */
const MAKER_NAMES = new Set(
  'apple samsung sony dyson philips bmw audi mercedes-benz renault peugeot citroen volkswagen tollens v33 ripolin dulux dulux-valentine compex therabody theragun hyperice theordinary deciem typology laroche-posay loreal loreal-paris garnier nivea pokemon lego hasbro mattel'.split(' '),
)

const KIND_OF_KNOWN: Readonly<Record<KnownHostKind, HolderKind>> = { directory: 'media', shop: 'big', guide: 'media', social: 'media' }

/** What a host is whatever a model says of it; null when it is not one of the lists. */
export function listedKind(rawHost: string): HolderKind | null {
  const host = siteHost(rawHost)
  const known = knownHostKind(host)
  if (known) return KIND_OF_KNOWN[known]
  // « boutique.amazon.co.uk »: any label but the extension, so that no country is forgotten.
  const labels = host.split('.').slice(0, -1)
  if (labels.some((label) => BIG_NAMES.has(label))) return 'big'
  return labels.some((label) => MAKER_NAMES.has(label)) ? 'maker' : null
}

export interface PageReading {
  /** The shop's own rank; null when it is not on the page. */
  rank: number | null
  /** The others, each host once at its best rank; `kind` is what the lists say. */
  others: PageHolder[]
}

const hostOf = (url: string): string => siteHost(new URL(url).hostname)

export function readHolders(results: ReadonlyArray<{ position: number; url: string }>, ownHosts: readonly string[]): PageReading {
  const others = new Map<string, PageHolder>()
  let rank: number | null = null
  for (const { position, url } of results) {
    const host = hostOf(url)
    if (ownHosts.includes(host)) rank ??= position
    else if (!others.has(host)) others.set(host, { rank: position, host, url, kind: listedKind(host) })
  }
  return { rank, others: [...others.values()] }
}

/** The first specialised shop. The lists have the last word over whoever filled `kind`. */
export const rivalOf = (holders: readonly PageHolder[]): PageHolder | null =>
  holders.find(({ host, kind }) => kind === 'specialist' && listedKind(host) === null) ?? null

/** The neighbours' extensions. « .co », « .io » or « .shop » say nothing of a country. */
const FOREIGN_EXTENSION = /\.(?:de|at|ch|be|lu|nl|es|pt|it|uk|ie|pl|cz|dk|se|us|ca|ma|dz|tn)$/
/** On thirty shops read on 31/12/2026, the French homes had 1.4 % of these words at least, a German one 0.3 %. */
const FRENCH_SHARE = 0.01

/** A shop for customers in France: on a .fr, whose home may be a bare list of products, or written in French. */
function sellsInFrance(host: string, homeText: string): boolean {
  if (host.endsWith('.fr')) return true
  const words = normalizeForMatch(homeText).split(' ')
  return !FOREIGN_EXTENSION.test(host) && countOf(words, FRENCH_WORDS) >= words.length * FRENCH_SHARE
}

/** What the judged specialist must also show: a word of the product on its home, and customers in France. */
export function isComparable(host: string, homeText: string, product: string): boolean {
  const home = stemsOf(homeText)
  return sellsInFrance(host, homeText) && productWords(product).some((word) => home.has(wordStem(word)))
}

/** Google's AI answer: none; not readable without another search; links to the rival, or does not (B10). */
export type AiAnswer = 'none' | 'unread' | 'cites' | 'silent'
export const AI_ANSWERS: readonly AiAnswer[] = ['none', 'unread', 'cites', 'silent']

/**
 * How a shop signs: « atelierdeslaques.example » writes « Atelier des Laques » in
 * the title of its home. Otherwise the name of its address. Null when it may be a
 * person's (A8).
 */
export function shopName(host: string, title: string): string | null {
  const labels = host.split('.').slice(0, -1)
  const label = labels[labels.length - 1] ?? host
  const bare = label.replace(/[^a-z0-9]/g, '')
  const words = [...title.matchAll(/[\p{L}\d]+/gu)]
  for (let first = 0; first < words.length; first++) {
    let run = ''
    for (let last = first; last < words.length && run.length < bare.length; last++) {
      run += normalizeForMatch(words[last][0]).replace(/ /g, '')
      if (run === bare) return publicName(title.slice(words[first].index, words[last].index + words[last][0].length))
    }
  }
  return publicName(label.split('-').filter(Boolean).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' '))
}

// ─── The searches it may use (B7) ────────────────────────────────────────────

/** One or two products, then whether Google knows the site at all. */
export const SEARCHES_PER_SHOP = 3
/** Searches the clients' pages keep for a whole month: about two per page. */
export const MONTHLY_RESERVE = 100
const MONTH_DAYS = 30

/**
 * What must stay for the clients' pages until the plan renews: the whole reserve
 * for a whole month, its share for the days left. An unknown date keeps it whole.
 */
export function searchReserve(renewsOn: string | null, today: string): number {
  if (!renewsOn) return MONTHLY_RESERVE
  const days = Math.round((Date.parse(renewsOn) - Date.parse(today)) / 86_400_000)
  if (!Number.isFinite(days) || days < 0) return MONTHLY_RESERVE
  return Math.ceil((MONTHLY_RESERVE * Math.min(Math.max(days, 1), MONTH_DAYS)) / MONTH_DAYS)
}
