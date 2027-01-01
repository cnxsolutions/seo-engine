// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — an online shop's place on Google, and who holds the page (P9f, F1)
// docs/cadrage-leads.md § P9f, rules B1 to B7, B10
// ─────────────────────────────────────────────────────────────────────────────
//
// Right after the sites are read (reading.ts), the shops whose contact window
// closes first: what they sell is searched on Google through SerpApi, never the
// server's Chrome. Two or three searches each: the product; a second one when the
// first page holds no comparable shop; then, when the shop was not seen, whether
// Google shows any page of its site.
//
// The searches are the clients' first (B7): the pass stops at what their pages
// need until the plan renews, and does not start when the count cannot be read.
//
// Nothing here writes to a prospect, nor prepares an e-mail. A log holds figures,
// never a name (R14).

import { readAccount } from '@/lib/serp/account'
import { SerpUnavailableError } from '@/lib/serp/fetch'
import { readFirstPage, type FirstPage } from '@/lib/serp/first-page'
import { fetchSuggestions } from '@/lib/serp/suggest'
import { prospectionSettings, serpApiKey, type ProspectionSettings } from '@/lib/settings/values'
import { readHomeWords, readSiteWords, type SiteWords } from '@/src/adapters/leads/site-reader'
import { parisDay } from '@/src/core/domain/leads/collection-days'
import {
  formsOf, isComparable, preciserSearch, readHolders, rivalOf, searchReserve, SEARCHES_PER_SHOP, variantsOf, type HolderKind, type PageHolder,
} from '@/src/core/domain/leads/shop'
import { siteHost } from '@/src/core/domain/leads/site'
import { judgeHolders, type HolderHome } from './holders'
import { inPool } from './pool'
import { saveStanding, shopsToSearch, type NewStanding, type QueuedLead, type ShopPage, type ShopToSearch } from './standing-store'

export const SHOPS_PER_RUN = 10
const HOMES_AT_ONCE = 4
/** Read to find the product's words; the model only needs the start: the menu and the promise. */
const HOME_CHARS = 5_000
const HOME_CHARS_FOR_MODEL = 1_500

export interface ShopCounts {
  searched: number
  /** Shops with a rival to be compared with. */
  rivals: number
}

export type ShopsOutcome =
  | { status: 'off'; reason: 'disabled' | 'no_key' }
  /** `reserve`: the searches left are kept for the clients' pages. */
  | ({ status: 'done' | 'reserve' } & ShopCounts)
  | ({ status: 'failed'; message: string } & ShopCounts)

export interface ShopsDeps {
  settings(): Promise<ProspectionSettings>
  /** Null without a key. Throws when the account cannot be read. */
  searches(): Promise<{ left: number; renewsOn: string | null } | null>
  shopsToSearch(today: string, limit: number): Promise<ShopToSearch[]>
  suggestions(product: string): Promise<string[]>
  firstPage(query: string): Promise<FirstPage>
  readHome(url: string): Promise<string | null>
  readSiteWords(siteUrl: string): Promise<SiteWords | null>
  judgeHolders(product: string, homes: readonly HolderHome[]): Promise<Map<string, HolderKind>>
  saveStanding(lead: QueuedLead, standing: NewStanding, today: string): Promise<void>
  now(): Date
}

async function searchesLeft(): Promise<{ left: number; renewsOn: string | null } | null> {
  const key = await serpApiKey()
  if (!key) return null
  const { account, accountError } = await readAccount(key)
  if (!account || account.searchesLeft === null) throw new Error(accountError ?? 'SerpApi ne dit pas combien de recherches il reste')
  return { left: account.searchesLeft, renewsOn: account.renewsOn }
}

const defaultDeps = (): ShopsDeps => ({
  settings: prospectionSettings,
  searches: searchesLeft,
  shopsToSearch,
  suggestions: async (product) => (await fetchSuggestions(product)).google,
  firstPage: readFirstPage,
  readHome: (url) => readHomeWords(url, HOME_CHARS),
  readSiteWords: (siteUrl) => readSiteWords(siteUrl),
  judgeHolders,
  saveStanding,
  now: () => new Date(),
})

export async function searchShops(deps: ShopsDeps = defaultDeps()): Promise<ShopsOutcome> {
  const settings = await deps.settings()
  if (!settings.enabled || !settings.sireneKey) return { status: 'off', reason: 'disabled' }

  const counts: ShopCounts = { searched: 0, rivals: 0 }
  try {
    const today = parisDay(deps.now())
    const shops = await deps.shopsToSearch(today, SHOPS_PER_RUN)
    if (shops.length === 0) return { status: 'done', ...counts }
    const account = await deps.searches()
    if (!account) return { status: 'off', reason: 'no_key' }

    let spendable = account.left - searchReserve(account.renewsOn, today)
    const firstPage = (query: string) => {
      spendable -= 1
      return deps.firstPage(query)
    }
    for (const shop of shops) {
      if (spendable < SEARCHES_PER_SHOP) return { status: 'reserve', ...counts }
      const standing = await searchOne(shop, { ...deps, firstPage })
      await deps.saveStanding(shop, standing, today)
      counts.searched += 1
      if (standing.google?.rival) counts.rivals += 1
    }
    return { status: 'done', ...counts }
  } catch (error) {
    return { status: 'failed', message: error instanceof Error ? error.message : String(error), ...counts }
  }
}

/** What one search showed. */
interface Seen {
  query: string
  rank: number | null
  resultsRead: number
  holders: PageHolder[]
  rival: PageHolder | null
  ai: ShopPage['ai']
}

async function searchOne(shop: ShopToSearch, deps: ShopsDeps): Promise<NewStanding> {
  const about = { audience: 'shop', products: shop.products } as const
  const own = [...new Set([siteHost(shop.domain), siteHost(new URL(shop.siteUrl).hostname)])]
  const searches = searchesOf(shop, deps)

  const wanted = (await searches.next()).value
  if (!wanted) return { ...about, outcome: 'no_demand' }
  const first = await answered(() => see(wanted, own, deps))
  if (!first) return { ...about, outcome: 'unreadable', query: wanted }

  let kept = first
  if (!first.rival) {
    const more = (await searches.next()).value
    const second = more ? await answered(() => see(more, own, deps)) : null
    if (second?.rival) kept = second
  }
  const { query, rank, resultsRead, holders, rival, ai } = kept
  const known = first.rank !== null || rank !== null || (await answered(() => isKnown(own, deps)))
  return { ...about, outcome: rank === null ? 'unlisted' : 'listed', query, rank, resultsRead, google: { known, holders, rival, ai } }
}

/** What to search for, best first: the products people look for, then a more precise search on the first of them (B4). */
async function* searchesOf(shop: ShopToSearch, deps: ShopsDeps): AsyncGenerator<string, undefined> {
  let firstVariants: string[] | null = null
  const given = new Set<string>()
  for (const product of shop.products) {
    const wanted = await lookedFor(product, deps)
    if (!wanted || given.has(wanted.query)) continue
    firstVariants ??= wanted.variants
    given.add(wanted.query)
    yield wanted.query
  }
  if (!firstVariants) return
  const site = await deps.readSiteWords(shop.siteUrl)
  const precise = site && preciserSearch(firstVariants, site.text)
  if (precise) yield precise
}

/** The longest form of a product Google suggests something from; null when nobody types any. */
async function lookedFor(product: string, deps: ShopsDeps): Promise<{ query: string; variants: string[] } | null> {
  for (const query of formsOf(product)) {
    const variants = variantsOf(query, await deps.suggestions(query))
    if (variants.length > 0) return { query, variants }
  }
  return null
}

/** Null when this search could not be read. A refused key or an exhausted quota stops the pass: the next one would fail too. */
async function answered<T>(search: () => Promise<T>): Promise<T | null> {
  try {
    return await search()
  } catch (error) {
    if (error instanceof SerpUnavailableError && error.kind !== 'config' && error.kind !== 'quota') return null
    throw error
  }
}

async function see(query: string, own: readonly string[], deps: ShopsDeps): Promise<Seen> {
  const page = await deps.firstPage(query)
  const { rank, others } = readHolders(page.results, own)
  const holders = await withKinds(query, others, deps)
  const rival = rivalOf(holders)
  return { query, rank, resultsRead: page.results.length, holders, rival, ai: aiOf(page.ai, rival) }
}

/** Those no list knows are read, then judged; a site that cannot be read keeps no kind. */
async function withKinds(query: string, holders: readonly PageHolder[], deps: ShopsDeps): Promise<PageHolder[]> {
  const unknown = holders.filter(({ kind }) => kind === null)
  const homes = (await inPool(unknown, HOMES_AT_ONCE, async ({ host, url }) => ({ host, text: await deps.readHome(`${new URL(url).origin}/`) })))
    .flatMap(({ host, text }) => (text ? [{ host, text }] : []))
  const judged = await deps.judgeHolders(query, homes.map(({ host, text }) => ({ host, text: text.slice(0, HOME_CHARS_FOR_MODEL) })))
  const kinds = new Map(homes.map(({ host, text }) => {
    const kind = judged.get(host) ?? 'other'
    return [host, kind === 'specialist' && !isComparable(host, text, query) ? 'other' : kind]
  }))
  return holders.map((holder) => ({ ...holder, kind: holder.kind ?? kinds.get(holder.host) ?? null }))
}

function aiOf(ai: FirstPage['ai'], rival: PageHolder | null): ShopPage['ai'] {
  if (!ai) return 'none'
  if (!ai.hosts) return 'unread'
  return rival && ai.hosts.includes(rival.host) ? 'cites' : 'silent'
}

/** Whether Google shows any page of the site it lives on. */
async function isKnown(own: readonly string[], deps: ShopsDeps): Promise<boolean> {
  const { results } = await deps.firstPage(`site:${own[own.length - 1]}`)
  return results.length > 0
}
