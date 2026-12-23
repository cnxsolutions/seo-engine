// ─────────────────────────────────────────────────────────────────────────────
// Click « Demander l'indexation » on one Search Console inspection link
// SEO Engine indexer - The Playwright driver, as validated by the 2026-12-05 trial.
// ─────────────────────────────────────────────────────────────────────────────
//
// Chrome itself is opened by chrome.ts, the same way for every action. What is
// particular to this screen: Google's own inspection link, never a URL in its
// place (a 404); and only VISIBLE text is read — the page holds a hidden
// « Indexing requested » before any click.

import type { Page } from 'playwright-core'
import { keepScreenshot, openChrome, visibleText, type DriverOptions } from './chrome.ts'
import { REQUEST_BUTTON, classifyDialogs, classifyScreenWithoutButton, excerpt, isSignInPage, type Answer } from './screen.ts'

const NAVIGATION_TIMEOUT_MS = 60_000
/** The inspection result loads in a few seconds; two minutes covers a slow day. */
const BUTTON_WAIT_MS = 120_000
/** Google tests the live URL before answering: 12 to 18 s in the trial. */
const ANSWER_WAIT_MS = 300_000
const POLL_MS = 2_000

const DIALOGS = '[role="dialog"], [role="alertdialog"]'

export async function requestIndexing(link: string, options: DriverOptions): Promise<Answer> {
  const context = await openChrome(options.profileDir)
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
