// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what an online shop has on its shelves, told by its addresses
// docs/cadrage-leads.md § P9f, rule B9 (F2)
// ─────────────────────────────────────────────────────────────────────────────
//
// Two things an audit sets side by side: how many products a shop lists, and
// whether one of its pages is given to the product people look for. Both are read
// in the addresses of its sitemap and in the links of its home, the same way for
// the prospect and for the other shop.
//
// The card of one item is not that page: « 3 boosters Terastal Festival » says
// little to whoever looks for « booster japonais ». « Semelle rehaussante
// invisible », one word more, is.
//
// The host never counts: an address can hold the words of another shop's product.
//
// Silence proves nothing: « no page » is only said of a shop whose sitemap was
// read whole, lists its products, and holds nothing that comes close.
//
// Pure: no network, no database.

import { normalizeForMatch } from '@/src/core/domain/text/text-utils'
import { productWords, wordStem } from './shop'

export interface Shelf {
  /** Products its sitemap lists; null when it does not show them. */
  products: number | null
  /** A page is given to the product; null when nothing tells. */
  page: boolean | null
}

/** What was read of a shop. */
export interface ShopAddresses {
  /** The pages its sitemap lists; null when it has none, or when a part of it could not be read. */
  listed: readonly string[] | null
  /** The links of its home to its other pages, with their words. */
  links: ReadonlyArray<{ url: string; label: string }>
  /** Of its home: a shop of one product gives it that page. */
  title: string
}

/** One item's card, as Shopify, WooCommerce, Wix, Squarespace and PrestaShop write it. `/boutique/x` is as often a category. */
const ITEM_ADDRESS = /\/(?:(?:products?|produits?|product-page|shop\/p)\/([^/]+)|(\d+-[^/]+)\.html)\/?$/i
/** « invisible », « bio », « japonaise »: with more, it is one item among others. */
const EXTRA_WORDS = 1

function pathOf(url: string): string {
  const { pathname } = new URL(url)
  try {
    return decodeURIComponent(pathname)
  } catch {
    return pathname
  }
}

function itemOf(url: string): string | null {
  const match = ITEM_ADDRESS.exec(pathOf(url))
  return match?.[1]?.toLowerCase() ?? match?.[2]?.toLowerCase() ?? null
}

/** Numbers say a model or an identifier, never what it is. */
const plainWords = (text: string): string[] => productWords(text).filter((word) => /[a-z]/.test(word))

type Same = (word: string, wanted: string) => boolean
const exactly: Same = (word, wanted) => wordStem(word) === wordStem(wanted)
/** « glycero » and « glycerophtalique »: close enough not to say « no page ». */
const closely: Same = (word, wanted) => word.startsWith(wordStem(wanted))

function holds(text: string, product: string, same: Same): boolean {
  const words = normalizeForMatch(text).split(' ')
  return productWords(product).every((wanted) => words.some((word) => same(word, wanted)))
}

function isGivenTo(url: string, product: string, same: Same): boolean {
  if (!holds(pathOf(url), product, same)) return false
  const item = itemOf(url)
  return item === null || plainWords(item).length <= plainWords(product).length + EXTRA_WORDS
}

/** The address says it: a page of its own for the product, not one item among others. */
export const isPageOf = (url: string, product: string): boolean => isGivenTo(url, product, exactly)

/** « Semelle rehaussante » for « semelle rehaussante homme »: a shop with that page would say it has one. */
function oneWordShort(product: string): string[] {
  const words = productWords(product)
  return words.length < 3 ? [] : words.map((_, left) => words.filter((_word, index) => index !== left).join(' '))
}

export function shelfOf({ listed, links, title }: ShopAddresses, product: string): Shelf {
  const products = listed && (new Set(listed.flatMap((url) => itemOf(url) ?? [])).size || null)
  const has = (wanted: string, same: Same): boolean =>
    holds(title, wanted, same)
    || (listed ?? []).some((url) => isGivenTo(url, wanted, same))
    || links.some(({ url, label }) => isGivenTo(url, wanted, same) || (itemOf(url) === null && holds(label, wanted, same)))
  if (has(product, exactly)) return { products, page: true }
  const comesClose = has(product, closely) || oneWordShort(product).some((shorter) => has(shorter, exactly))
  return { products, page: products === null || comesClose ? null : false }
}
