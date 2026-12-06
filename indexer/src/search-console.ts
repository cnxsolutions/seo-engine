// ─────────────────────────────────────────────────────────────────────────────
// Click « Demander l'indexation » on one Search Console inspection link
// SEO Engine indexer - The Playwright driver, as validated by the 2026-12-05 trial.
// ─────────────────────────────────────────────────────────────────────────────
//
// What the trial taught, and why the code looks like this:
//
//   - Google Chrome (`channel: 'chrome'`), WITH a window on the virtual screen
//     (Xvfb, entry.sh), without the « controlled by automation » flag: a
//     headless or flagged browser is what Google's checks look for.
//   - Google's own inspection link, never a URL in its place (a 404).
//   - Only VISIBLE text is read: the page holds a hidden « Indexing requested »
//     before any click.
//   - One fresh browser per request, closed after: three requests per site and
//     per day do not justify keeping Chrome in memory on a shared VPS.

import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright-core'
import { REQUEST_BUTTON, classifyDialogs, classifyScreenWithoutButton, excerpt, isSignInPage, type Answer } from './screen.ts'

export interface DriverOptions {
  /** The Chrome profile holding the Google session (volume, mode 700). */
  profileDir: string
  /** Screenshots of every answer but « requested », to fix the patterns when Google changes its screen. */
  screensDir: string
}

const NAVIGATION_TIMEOUT_MS = 60_000
/** The inspection result loads in a few seconds; two minutes covers a slow day. */
const BUTTON_WAIT_MS = 120_000
/** Google tests the live URL before answering: 12 to 18 s in the trial. */
const ANSWER_WAIT_MS = 300_000
const POLL_MS = 2_000
const KEPT_SCREENSHOTS = 30

const DIALOGS = '[role="dialog"], [role="alertdialog"]'

export async function requestIndexing(link: string, options: DriverOptions): Promise<Answer> {
  releaseStaleLock(options.profileDir)
  const context = await chromium.launchPersistentContext(options.profileDir, {
    channel: 'chrome',
    headless: false,
    viewport: null,
    // --no-sandbox: Chrome's sandbox needs user namespaces, which Docker's
    // default seccomp profile refuses. The browser only ever opens
    // search.google.com, and the container drops every capability.
    args: ['--no-sandbox', '--disable-blink-features=AutomationControlled', '--window-position=0,0', '--window-size=1366,900', '--lang=fr-FR'],
    ignoreDefaultArgs: ['--enable-automation'],
  })
  try {
    const page = context.pages()[0] ?? (await context.newPage())
    const answer = await clickRequest(page, link).catch((error: unknown): Answer => ({
      outcome: 'failed',
      detail: `Navigateur : ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`,
    }))
    if (answer.outcome !== 'requested') await keepScreenshot(page, options.screensDir, answer.outcome)
    return answer
  } finally {
    await context.close().catch(() => undefined)
  }
}

async function clickRequest(page: Page, link: string): Promise<Answer> {
  await page.goto(link, { waitUntil: 'domcontentloaded', timeout: NAVIGATION_TIMEOUT_MS })

  const button = page.getByText(REQUEST_BUTTON).filter({ visible: true }).first()
  const buttonDeadline = Date.now() + BUTTON_WAIT_MS
  for (;;) {
    if (isSignInPage(page.url())) return { outcome: 'login_required', detail: 'Google demande de se reconnecter.' }
    if ((await button.count()) > 0) break
    const screen = classifyScreenWithoutButton(await visibleText(page))
    if (screen.outcome === 'challenge' || Date.now() > buttonDeadline) return screen
    await page.waitForTimeout(POLL_MS)
  }

  await button.click()

  const answerDeadline = Date.now() + ANSWER_WAIT_MS
  for (;;) {
    await page.waitForTimeout(POLL_MS)
    if (isSignInPage(page.url())) return { outcome: 'login_required', detail: 'Google demande de se reconnecter.' }
    const dialogs = await page.locator(DIALOGS).filter({ visible: true }).allInnerTexts()
    const answer = classifyDialogs(dialogs)
    if (answer) return answer
    if (Date.now() > answerDeadline) return { outcome: 'failed', detail: `Pas de réponse de Google en 5 min. ${excerpt(dialogs.at(-1) ?? '')}` }
  }
}

async function visibleText(page: Page): Promise<string> {
  return page.locator('body').innerText({ timeout: 5_000 }).catch(() => '')
}

/**
 * Chrome locks its profile with Singleton* files named after the host. One
 * browser at a time in this container (server.ts) and a fixed hostname
 * (compose): a lock still there is a leftover of a killed run.
 */
function releaseStaleLock(profileDir: string): void {
  for (const name of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
    rmSync(join(profileDir, name), { force: true })
  }
}

async function keepScreenshot(page: Page, screensDir: string, outcome: string): Promise<void> {
  try {
    await page.screenshot({ path: join(screensDir, `${Date.now()}-${outcome}.png`) })
    const files = readdirSync(screensDir).filter((name) => name.endsWith('.png')).sort()
    for (const old of files.slice(0, Math.max(0, files.length - KEPT_SCREENSHOTS))) rmSync(join(screensDir, old), { force: true })
  } catch {
    // A screenshot is a help for later, never a reason to change the answer.
  }
}
