// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — an online shop beside the one its customers find first
// docs/cadrage-leads.md § P9f, rules A5, B2, B9, B11 (F2)
// ─────────────────────────────────────────────────────────────────────────────
//
// The same rules as on Google Maps (comparison.ts): a row exists only when both
// figures were read, `behind` is a gap a customer sees, and without one there is
// no e-mail.
//
// Two things are a reason to write by themselves (B11): a home that asks Google
// to keep it out, and a shop Google shows no page of. The number of products is
// shown, but never one: a small shop is not blamed for being small.
//
// Pure: no network, no database.

import type { AuditReport, AuditShop } from './audit'
import { displaySide, more, needsSpeed, SHOWN_FIRST, type Side } from './comparison'
import { visitsFrom, type Estimate } from './demand'

export type ShopRow =
  | { id: 'page'; side: Side; own: boolean }
  /** `own` null: not on the first page. */
  | { id: 'place' | 'products' | 'pages' | 'display'; side: Side; own: number | null; rival: number }
export type ShopRowId = ShopRow['id']

/** The rows of « vous face à … »; empty without a shop to compare with. */
export function shopRows({ shop, checks, test }: AuditReport): ShopRow[] {
  if (!shop?.rival) return []
  const { rank, shelf, rival } = shop
  const rows: ShopRow[] = [{ id: 'place', side: rank !== null && rank < rival.rank ? 'ahead' : 'behind', own: rank, rival: rival.rank }]
  if (shelf.page !== null && rival.page) rows.push({ id: 'page', side: shelf.page ? 'even' : 'behind', own: shelf.page })

  const pages = checks.find((check) => check.id === 'pages')?.value ?? null
  if (shelf.products !== null && rival.products !== null) {
    rows.push({ id: 'products', side: more(shelf.products, rival.products), own: shelf.products, rival: rival.products })
  } else if (pages !== null && rival.pages !== null) {
    rows.push({ id: 'pages', side: more(pages, rival.pages), own: pages, rival: rival.pages })
  }

  const display = test?.mainContentMs ?? null
  const rivalDisplay = rival.test?.mainContentMs ?? null
  if (display !== null && rivalDisplay !== null) rows.push({ id: 'display', side: displaySide(display, rivalDisplay), own: display, rival: rivalDisplay })
  return rows
}

/** `closed`: its home asks Google to keep it out; `unknown`: Google answered that it shows none of its pages. */
export type ShopBlock = 'closed' | 'unknown'

export function shopBlock({ shop, checks }: AuditReport): ShopBlock | null {
  // Whatever its home asks, a shop on the page is shown.
  if (!shop || shop.rank !== null) return null
  if (checks.some((check) => check.id === 'indexable' && check.verdict === 'bad')) return 'closed'
  return shop.known === false ? 'unknown' : null
}

/** What the other shop has more, which an e-mail may name; nothing for whoever comes before it. */
export function shopGaps(report: AuditReport): ShopRow[] {
  const rows = shopRows(report)
  if (rows[0]?.side !== 'behind') return []
  const rank = report.shop?.rank ?? null
  return rows.filter((row) => row.side === 'behind' && (row.id !== 'place' || rank === null || rank > SHOWN_FIRST))
}

/** What CNX can change for it: being seen, a page, a faster display. */
const WORTH_WRITING: readonly ShopRowId[] = ['place', 'page', 'display']

/** How many things an e-mail to a shop can say; zero, no e-mail (A5). */
export function shopReasons(report: AuditReport): number {
  const gaps = shopGaps(report)
  const block = shopBlock(report) ? 1 : 0
  return block || gaps.some(({ id }) => WORTH_WRITING.includes(id)) ? block + gaps.length : 0
}

/** The visits one of the first three places can bring; null without a figure from Google, and for whoever has one (A7). */
export function visitsAtStake({ shop, demand }: AuditReport): Estimate | null {
  if (!shop || !demand || (shop.rank !== null && shop.rank <= SHOWN_FIRST)) return null
  return visitsFrom(demand, shop.ai !== 'none')
}

// ─── What to say first, and what to do ───────────────────────────────────────

/** `others`: not on the first page; `first`, `shown`, `below`: where it ranks. */
export type ShopHeadline = ShopBlock | 'others' | 'first' | 'shown' | 'below'

export function shopHeadline(report: AuditReport, { rank }: AuditShop): ShopHeadline {
  const block = shopBlock(report)
  if (block) return block
  if (rank === null) return 'others'
  return rank === 1 ? 'first' : rank <= SHOWN_FIRST ? 'shown' : 'below'
}

/** `create_page`: none was found; `complete_page`: there is one; `own_page`: nothing tells. */
export type ShopStepId = 'open' | 'declare' | 'create_page' | 'complete_page' | 'own_page' | 'mobile' | 'title' | 'speed'
const STEPS = 3

export function shopSteps(report: AuditReport, { rank, shelf }: AuditShop): ShopStepId[] {
  const block = shopBlock(report)
  const toFix = (id: 'mobile' | 'title') => report.checks.some((check) => check.id === id && check.verdict !== 'ok')
  const page: ShopStepId = shelf.page === null ? 'own_page' : shelf.page ? 'complete_page' : 'create_page'
  const steps: Array<[ShopStepId, boolean]> = [
    ['open', block === 'closed'],
    ['declare', block === 'unknown'],
    [page, rank === null || rank > SHOWN_FIRST],
    ['mobile', toFix('mobile')],
    ['title', toFix('title')],
    ['speed', needsSpeed(report)],
  ]
  return steps.filter(([, needed]) => needed).map(([id]) => id).slice(0, STEPS)
}
