// ─────────────────────────────────────────────────────────────────────────────
// Where a profile stands on Google Maps, seen by a stranger (F2)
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
import { collectResults } from './maps-dom.ts'
import {
  CONSENT_HOST, END_OF_LIST, isTrafficCheck, NOTHING_FOUND, placeAddress, readPoint, readPosition, REFUSE_COOKIES, searchAddress, unreadable,
  type MapsOutcome, type Point, type PointAnswer, type Position, type PositionsAnswer,
} from './maps-screen.ts'
import { excerpt, isChallenge } from './screen.ts'

const NAVIGATION_TIMEOUT_MS = 40_000
const LIST_WAIT_MS = 15_000
const POINT_WAIT_MS = 10_000
const SCROLL_PAUSE_MS = 1_200
/** Maps shows sixty results or a little more, and people stop long before. */
const MAX_RESULTS = 60
const MAX_SCROLLS = 25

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
  const feed = page.locator('div[role="feed"]').first()
  const listed = await feed.waitFor({ timeout: LIST_WAIT_MS }).then(() => true, () => false)
  if (!listed) {
    // One result only: Maps opens its place instead of a list.
    if (/\/maps\/place\//.test(page.url())) return readPosition(keyword, [{ name: (await page.title()).replace(/ [-–] Google Maps$/, ''), href: page.url(), sponsored: false }], feature)
    return NOTHING_FOUND.test(await visibleText(page)) ? { ...unreadable(keyword), outcome: 'absent' } : unreadable(keyword)
  }
  await scrollToTheEnd(page)
  return readPosition(keyword, await feed.evaluate(collectResults), feature)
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
    await page.waitForURL((url) => url.hostname !== CONSENT_HOST, { timeout: NAVIGATION_TIMEOUT_MS, waitUntil: 'domcontentloaded' })
  }
  if (isTrafficCheck(page.url())) {
    const text = await visibleText(page)
    throw new Stopped('challenge', isChallenge(text) ? excerpt(text) : 'Google vérifie que ce n’est pas un robot.')
  }
}
