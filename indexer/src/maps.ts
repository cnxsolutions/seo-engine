// ─────────────────────────────────────────────────────────────────────────────
// Where a profile stands on Google Maps, seen by a stranger (F2, P9a)
// SEO Engine indexer - The Playwright driver, as walked in the F0 trial.
// ─────────────────────────────────────────────────────────────────────────────
//
// NEVER the owner's profile: a Chrome signed out, born empty and thrown away. The
// ranking is then the one a customer sees, and the owner's account is not in it (R4).
// The lock of server.ts still holds it: one Chrome at a time on this small server.

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import { keepScreenshot, openChrome, visibleText, type DriverOptions } from './chrome.ts'
import { collectOpenPlace, collectResults } from './maps-dom.ts'
import {
  CONSENT_HOST, END_OF_LIST, isTrafficCheck, NOTHING_FOUND, placeAddress, readPlaces, readPoint, readPosition, REFUSE_COOKIES, searchAddress, unreadable,
  type MapsOutcome, type PlaceRow, type PlacesAnswer, type Point, type PointAnswer, type Position, type PositionsAnswer,
} from './maps-screen.ts'
import { excerpt, isChallenge } from './screen.ts'

const NAVIGATION_TIMEOUT_MS = 40_000
const LIST_WAIT_MS = 15_000
const POINT_WAIT_MS = 10_000
const SCROLL_PAUSE_MS = 1_200
/** Maps shows sixty results or a little more, and people stop long before. */
const MAX_RESULTS = 60
const MAX_SCROLLS = 25
/** Shops and restaurants: how many places are opened to read the site their list does not show. */
const OPENED_PLACES = 5

class Stopped extends Error {
  readonly outcome: MapsOutcome
  constructor(outcome: MapsOutcome, detail: string) {
    super(detail)
    this.outcome = outcome
  }
}

/** The centre of a town, as Maps itself places it. */
export const findPoint = (place: string, options: DriverOptions): Promise<PointAnswer> =>
  asStranger<PointAnswer>(options, 'ville', async (page) => {
    await open(page, placeAddress(place))
    const deadline = Date.now() + POINT_WAIT_MS
    for (;;) {
      const point = /\/maps\/place\//.test(page.url()) ? readPoint(page.url()) : null
      if (point) return { outcome: 'ok', detail: null, point }
      if (Date.now() > deadline) throw new Stopped('failed', `« ${place} » : Google Maps ne montre pas une ville.`)
      await page.waitForTimeout(500)
    }
  }, (outcome, detail) => ({ outcome, detail, point: null }))

export function readPositions(keywords: readonly string[], point: Point, feature: string, options: DriverOptions): Promise<PositionsAnswer> {
  // What was read before Google stopped us is kept: it was read.
  const positions: Position[] = []
  return asStranger<PositionsAnswer>(options, 'maps', async (page) => {
    for (const keyword of keywords) {
      if (positions.length > 0) await page.waitForTimeout(1_500 + Math.random() * 2_000)
      const position = await readOne(page, keyword, point, feature)
      if (position.outcome === 'unreadable') await keepScreenshot(page, options.screensDir, 'maps-illisible')
      positions.push(position)
    }
    return { outcome: 'ok', detail: null, positions }
  }, (outcome, detail) => ({ outcome, detail, positions }))
}

async function readOne(page: Page, keyword: string, point: Point, feature: string): Promise<Position> {
  await open(page, searchAddress(keyword, point))
  const rows = await readRows(page)
  if (rows === null) return unreadable(keyword)
  return rows.length === 0 ? { ...unreadable(keyword), outcome: 'absent' } : readPosition(keyword, rows, feature)
}

/** Whoever Maps shows for « plombier Brest », as typed: the town is in the words, Maps frames it by itself. */
export const searchPlaces = (query: string, options: DriverOptions): Promise<PlacesAnswer> =>
  asStranger<PlacesAnswer>(options, 'recherche', async (page) => {
    await open(page, placeAddress(query))
    const rows = await readRows(page)
    const places = readPlaces(await withSites(page, rows ?? []))
    if (rows === null || (rows.length > 0 && places.length === 0)) {
      await keepScreenshot(page, options.screensDir, 'recherche-illisible')
      return { outcome: 'unreadable', detail: 'Aucune liste de résultats lue.', places: [] }
    }
    return { outcome: 'ok', detail: null, places }
  }, (outcome, detail) => ({ outcome, detail, places: [] }))

/**
 * The lists of shops and restaurants show no site at all, and no telephone for the
 * second: only the place itself does. One that does not open stops the search: a
 * place without a site and a place that was not read are not the same thing.
 */
async function withSites(page: Page, rows: readonly PlaceRow[]): Promise<PlaceRow[]> {
  const listed = rows.filter(({ sponsored }) => !sponsored)
  if (listed.some(({ website }) => website !== null)) return listed
  const opened: PlaceRow[] = []
  for (const row of listed.slice(0, OPENED_PLACES)) {
    await open(page, row.href)
    await page.locator('[role="main"] [data-item-id]').first().waitFor({ timeout: LIST_WAIT_MS })
    const { stars, website, text } = await page.locator('body').evaluate(collectOpenPlace)
    opened.push({ ...row, stars: row.stars ?? stars, website, text: `${text} | ${row.text}` })
  }
  return [...opened, ...listed.slice(OPENED_PLACES)]
}

/** The results on the page; none when Maps says it finds nothing; null when nothing could be read. */
async function readRows(page: Page): Promise<PlaceRow[] | null> {
  const feed = page.locator('div[role="feed"]').first()
  if (await feed.waitFor({ timeout: LIST_WAIT_MS }).then(() => true, () => false)) {
    await scrollToTheEnd(page)
    const rows = await feed.evaluate(collectResults)
    return rows.length > 0 ? rows : null
  }
  // One result only: Maps opens its place instead of a list.
  if (/\/maps\/place\//.test(page.url())) {
    const said = await page.locator('body').evaluate(collectOpenPlace)
    return [{ ...said, name: (await page.title()).replace(/\s[-–]\sGoogle\sMaps$/, ''), href: page.url(), sponsored: false }]
  }
  return NOTHING_FOUND.test(await visibleText(page)) ? [] : null
}

/** The list grows as it is scrolled: until its end, sixty results, or three turns that bring nothing. */
async function scrollToTheEnd(page: Page): Promise<void> {
  const feed = page.locator('div[role="feed"]').first()
  let before = 0
  let still = 0
  for (let turn = 0; turn < MAX_SCROLLS; turn++) {
    const count = await feed.locator('a[href*="/maps/place/"]').count()
    still = count === before ? still + 1 : 0
    if (count >= MAX_RESULTS || still >= 3 || (await page.getByText(END_OF_LIST).count()) > 0) return
    before = count
    await feed.evaluate((list) => list.scrollTo(0, list.scrollHeight))
    await page.waitForTimeout(SCROLL_PAUSE_MS)
  }
}

// ─── A Chrome nobody is signed in to ─────────────────────────────────────────

async function asStranger<T>(options: DriverOptions, label: string, run: (page: Page) => Promise<T>, stopped: (outcome: MapsOutcome, detail: string) => T): Promise<T> {
  const folder = mkdtempSync(join(tmpdir(), 'maps-'))
  try {
    const context = await openChrome(folder, { locale: 'fr-FR', timezoneId: 'Europe/Paris' })
    try {
      const page = context.pages()[0] ?? (await context.newPage())
      try {
        return await run(page)
      } catch (error) {
        const outcome = error instanceof Stopped ? error.outcome : 'failed'
        await keepScreenshot(page, options.screensDir, `${label}-${outcome}`)
        const message = error instanceof Error ? error.message.split('\n')[0] : String(error)
        return stopped(outcome, error instanceof Stopped ? message : `Navigateur : ${message}`)
      }
    } finally {
      await context.close().catch(() => undefined)
    }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

async function open(page: Page, address: string): Promise<void> {
  await page.goto(address, { waitUntil: 'domcontentloaded', timeout: NAVIGATION_TIMEOUT_MS })
  if (new URL(page.url()).hostname === CONSENT_HOST) {
    await page.getByRole('button', { name: REFUSE_COOKIES }).first().click()
    // Not `waitForURL`: Google sometimes cuts its own way back with a second redirect, and that throws.
    const deadline = Date.now() + NAVIGATION_TIMEOUT_MS
    while (new URL(page.url()).hostname === CONSENT_HOST) {
      if (Date.now() > deadline) throw new Stopped('failed', 'La page des cookies de Google ne se ferme pas.')
      await page.waitForTimeout(300)
    }
    await page.waitForLoadState('domcontentloaded', { timeout: NAVIGATION_TIMEOUT_MS })
  }
  if (isTrafficCheck(page.url())) {
    const text = await visibleText(page)
    throw new Stopped('challenge', isChallenge(text) ? excerpt(text) : 'Google vérifie que ce n’est pas un robot.')
  }
}
