// ─────────────────────────────────────────────────────────────────────────────
// Moving about the owner's screens of a Google profile (F1, F3)
// SEO Engine indexer - What every action on them shares: opening, waiting, stopping.
// ─────────────────────────────────────────────────────────────────────────────
//
// The text of the page is looked at for a captcha only when the expected screen
// is missing: a review, or a post, may well speak of one.

import type { Page } from 'playwright-core'
import { keepScreenshot, openChrome, visibleText, type DriverOptions } from './chrome.ts'
import { NO_ACCESS, type ProfileOutcome } from './profile-screen.ts'
import { excerpt, isChallenge, isSignInPage } from './screen.ts'

const NAVIGATION_TIMEOUT_MS = 45_000
const SCREEN_WAIT_MS = 30_000
export const POLL_MS = 500

/** Google showed something else than the screen asked for. */
export class Stopped extends Error {
  readonly outcome: ProfileOutcome
  constructor(outcome: ProfileOutcome, detail: string) {
    super(detail)
    this.outcome = outcome
  }
}

/** Opens Chrome for one action; whatever stops it is an answer, with a screenshot beside it. */
export async function onPage<T>(options: DriverOptions, label: string, run: (page: Page) => Promise<T>, stopped: (outcome: ProfileOutcome, detail: string) => T): Promise<T> {
  const context = await openChrome(options.profileDir)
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
}

export async function open(page: Page, address: string): Promise<void> {
  await page.goto(address, { waitUntil: 'domcontentloaded', timeout: NAVIGATION_TIMEOUT_MS })
}

/** Waits for what the screen should hold, stopping at the first sign-in page, challenge or refusal. */
export async function until<T>(page: Page, what: string, look: () => Promise<T | null>): Promise<T> {
  const deadline = Date.now() + SCREEN_WAIT_MS
  for (;;) {
    if (isSignInPage(page.url())) throw new Stopped('login_required', 'Google demande de se reconnecter.')
    const found = await look()
    if (found !== null) return found
    const text = await visibleText(page)
    if (isChallenge(text)) throw new Stopped('challenge', excerpt(text))
    if (NO_ACCESS.test(text)) throw new Stopped('no_access', 'Le compte Google n’a plus accès à cette fiche.')
    if (Date.now() > deadline) throw new Stopped('failed', `${what} : écran inattendu. ${excerpt(text)}`)
    await page.waitForTimeout(POLL_MS)
  }
}

/** A person reads before clicking. */
export const pause = (page: Page) => page.waitForTimeout(700 + Math.random() * 1_100)
