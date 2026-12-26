// ─────────────────────────────────────────────────────────────────────────────
// The Google profiles of the account: their list, and one of them read (F1)
// SEO Engine indexer - The Playwright driver, as walked in the F0 trial.
// ─────────────────────────────────────────────────────────────────────────────
//
// Reads only: nothing is typed, and the clicks are tabs and « Suivant ». Each
// screen has its own address, which spares the panel Google opens over a search
// page. A screen that is not the one expected stops the reading whole: half a
// reading would show a profile that lost its reviews.

import type { Locator, Page } from 'playwright-core'
import { onPage, open, pause, POLL_MS, Stopped, until } from './business-page.ts'
import { visibleText, type DriverOptions } from './chrome.ts'
import { collectReviews, collectRows } from './profile-dom.ts'
import {
  ENGAGEMENT_TAB, LISTINGS_HOME, NEXT_PAGE, NOT_VERIFIED, SEARCHES_TAB,
  performanceScreen, readEngagement, readHeadFigure, readListRow, readOverview, readReview, readSearches, readStars, readNumber, reviewsScreen,
  type ListAnswer, type ListedProfile, type ProfileReading, type ReadingAnswer, type ReadNumber,
} from './profile-screen.ts'

const TAB_WAIT_MS = 12_000
/** Ten profiles a page: two hundred is more than an account ever holds here. */
const MAX_LIST_PAGES = 20

export const listProfiles = (options: DriverOptions): Promise<ListAnswer> =>
  onPage<ListAnswer>(options, 'fiches', async (page) => ({ outcome: 'ok', detail: null, profiles: await readList(page) }), (outcome, detail) => ({ outcome, detail, profiles: [] }))

export const readProfile = (listing: string, options: DriverOptions): Promise<ReadingAnswer> =>
  onPage<ReadingAnswer>(options, 'fiche', async (page) => ({ outcome: 'ok', detail: null, reading: await readOne(page, listing) }), (outcome, detail) => ({ outcome, detail, reading: null }))

// ─── The list ────────────────────────────────────────────────────────────────

async function readList(page: Page): Promise<ListedProfile[]> {
  await open(page, LISTINGS_HOME)
  const found = new Map<string, ListedProfile>()
  for (let turn = 0; turn < MAX_LIST_PAGES; turn++) {
    const rows = await until(page, 'La liste des fiches', async () => {
      const read = (await page.locator('body').evaluate(collectRows)).flatMap((row) => readListRow(row) ?? [])
      return read.some(({ listing }) => !found.has(listing)) ? read : null
    })
    for (const row of rows) found.set(row.listing, row)

    const next = page.getByRole('button', { name: NEXT_PAGE }).filter({ visible: true }).first()
    if ((await next.count()) === 0 || (await next.getAttribute('aria-disabled')) === 'true' || (await next.isDisabled())) break
    await pause(page)
    await next.click()
  }
  return [...found.values()]
}

// ─── One profile ─────────────────────────────────────────────────────────────

const REVIEW_COUNT = /^\(?\s*(\d[\d\s.,]*)\s*(avis|reviews?)\s*\)?$/i

async function readOne(page: Page, listing: string): Promise<ProfileReading> {
  await open(page, reviewsScreen(listing))
  const heading = page.getByRole('heading', { name: /^\s*(avis|reviews)\s*$/i }).first()
  await until(page, 'Les avis', async () => ((await heading.count()) > 0 ? true : null))
  // The heading comes first, the reviews a moment later; a profile without any has none to wait for.
  await page.locator('article').first().waitFor({ timeout: 6_000 }).catch(() => undefined)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date())
  const reviews = (await page.locator('body').evaluate(collectReviews)).flatMap((block) => readReview(block, today) ?? [])
  const lines = (await visibleText(page)).split('\n')
  const count = lines.flatMap((line) => REVIEW_COUNT.exec(line.trim())?.[1] ?? []).map(readNumber).find((read) => read !== null)
  const rating = reviews.length > 0 || count ? readStars(await page.locator('[role="img"][aria-label]').first().getAttribute('aria-label').catch(() => null)) : null
  if (count && count.value > 0 && reviews.length === 0) throw new Stopped('failed', `Avis illisibles : ${count.value} annoncés, aucun lu.`)

  await pause(page)
  await open(page, performanceScreen(listing))
  const screen = await until(page, 'Les performances', async () => {
    if ((await page.getByRole('tab', { name: ENGAGEMENT_TAB }).count()) > 0) return 'shown'
    return NOT_VERIFIED.test(await visibleText(page)) ? 'withheld' : null
  })
  // Neither a count nor a review: « none yet » or a screen that changed, and zero would be a guess.
  const known = { rating, reviewCount: count?.value ?? (reviews.length || null), reviews }
  if (screen === 'withheld') return { ...NO_FIGURES, ...known }
  const overview = await settled(page, readOverview, ({ views, interactions }) => views !== null || interactions !== null)

  const engagement = await openTab(page, page.getByRole('tab', { name: ENGAGEMENT_TAB }), readEngagement, ({ months, calls }) => months.length > 0 || calls !== null)
  const exact = async (figure: ReadNumber | null | undefined, chip: RegExp) => {
    if (!figure) return null
    return figure.rounded ? ((await openTab(page, page.getByRole('button', { name: chip }), readHeadFigure, (read) => read !== null)) ?? figure.value) : figure.value
  }
  const calls = await exact(engagement?.calls, /^\s*(appels|calls)\s*$/i)
  const directions = await exact(engagement?.directions, /^\s*(itinéraires?|directions)\s*$/i)
  const websiteClicks = await exact(engagement?.websiteClicks, /^\s*(clics vers le site web|website clicks)\s*$/i)
  const searches = await openTab(page, page.getByRole('tab', { name: SEARCHES_TAB }), readSearches, (read) => read.searches.length > 0)

  return { ...NO_FIGURES, ...overview, ...searches, ...known, calls, directions, websiteClicks, months: engagement?.months ?? [] }
}

const NO_FIGURES = {
  period: null, views: null, interactions: null, calls: null, directions: null, websiteClicks: null, months: [], searches: [], searchesTotal: null,
} satisfies Partial<ProfileReading>

/** Presses a tab and reads what it opens; null when it is not offered, or when Google has nothing to show there. */
async function openTab<T>(page: Page, control: Locator, read: (text: string) => T, ready: (value: T) => boolean): Promise<T | null> {
  const tab = control.filter({ visible: true }).first()
  if ((await tab.count()) === 0) return null
  await pause(page)
  await tab.click()
  return settled(page, read, ready)
}

/** Google's figures roll up to their value: a reading counts once two in a row agree. */
async function settled<T>(page: Page, read: (text: string) => T, ready: (value: T) => boolean): Promise<T | null> {
  const deadline = Date.now() + TAB_WAIT_MS
  let before: string | null = null
  for (;;) {
    await page.waitForTimeout(POLL_MS * 2)
    const value = read(await visibleText(page))
    const now = JSON.stringify(value)
    if (ready(value) && now === before) return value
    if (Date.now() > deadline) return null
    before = now
  }
}
