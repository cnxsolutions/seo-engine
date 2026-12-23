// ─────────────────────────────────────────────────────────────────────────────
// « Trouver de nouveaux mots clés » in the Keyword Planner, export read (M3, ADS-1)
// SEO Engine indexer - The Playwright driver, as walked step by step in the M0 trial.
// ─────────────────────────────────────────────────────────────────────────────
//
// Home → « Trouver de nouveaux mots clés » → the seeds, Enter between each →
// « Obtenir des résultats » → `file_download` → « .csv ». The same door serves
// the volumes of a list (ADS-2): the seeds come first in the export. Never
// « Obtenir le volume de recherche et les prévisions »: that path saves a plan
// in the account, and its export gives campaign forecasts, not volumes.
//
// Google's rules for a robot are the indexing ones (R9): one search at a time
// (server.ts), a person's pace (pauses, typing delay), and the first captcha
// or sign-in page stops everything — the engine blocks the session, never
// retries.

import { readFile } from 'node:fs/promises'
import type { Locator, Page } from 'playwright-core'
import { keepScreenshot, openChrome, visibleText, type DriverOptions } from './chrome.ts'
import { PlannerExportError, parsePlannerExport } from './planner-export.ts'
import {
  CSV_ITEM,
  DISCOVER_BUTTON,
  DOWNLOAD_BUTTON,
  GET_RESULTS_BUTTON,
  NO_IDEAS,
  PLANNER_HOME,
  RESULTS_READY,
  SEED_BOX_PLACEHOLDER,
  WRONG_ZONE_DETAIL,
  failed,
  zoneIsFrance,
  type PlannerAnswer,
} from './planner-screen.ts'
import { excerpt, isChallenge, isSignInPage } from './screen.ts'

const NAVIGATION_TIMEOUT_MS = 60_000
/** Google Ads loads slowly: 10 to 12 s in the trial. */
const SCREEN_WAIT_MS = 90_000
const RESULTS_WAIT_MS = 120_000
/** Google may first say « no result » while it is still loading. */
const NO_IDEAS_AFTER_MS = 15_000
const DOWNLOAD_WAIT_MS = 60_000
const POLL_MS = 2_000

const MENU_ITEMS = '[role=menuitem], material-select-item, li, [role=option]'

export async function findKeywordIdeas(seeds: readonly string[], options: DriverOptions): Promise<PlannerAnswer> {
  const context = await openChrome(options.profileDir, { acceptDownloads: true })
  try {
    const page = context.pages()[0] ?? (await context.newPage())
    const answer = await discover(page, seeds).catch((error: unknown): PlannerAnswer => {
      if (error instanceof PlannerExportError) return failed(error.message)
      return failed(`Navigateur : ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`)
    })
    if (answer.outcome !== 'ok') await keepScreenshot(page, options.screensDir, `planner-${answer.outcome}`)
    return answer
  } finally {
    await context.close().catch(() => undefined)
  }
}

async function discover(page: Page, seeds: readonly string[]): Promise<PlannerAnswer> {
  await page.goto(PLANNER_HOME, { waitUntil: 'domcontentloaded', timeout: NAVIGATION_TIMEOUT_MS })

  const discoverButton = page.getByText(DISCOVER_BUTTON).filter({ visible: true }).first()
  const home = await waitFor(page, discoverButton, 'Accueil du planificateur')
  if (home) return home
  await humanPause(page)
  await discoverButton.click()

  const box = page.getByPlaceholder(SEED_BOX_PLACEHOLDER).filter({ visible: true }).first()
  const form = await waitFor(page, box, 'Champ des mots clés')
  if (form) return form
  await box.click()
  for (const seed of seeds) {
    await page.keyboard.type(seed.trim(), { delay: 70 })
    await page.waitForTimeout(400)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(600)
  }
  await humanPause(page)
  await page.getByRole('button', { name: GET_RESULTS_BUTTON }).filter({ visible: true }).first().click()

  const started = Date.now()
  for (;;) {
    await page.waitForTimeout(POLL_MS)
    const stop = await stopped(page)
    if (stop) return stop
    const text = await visibleText(page)
    if (RESULTS_READY.test(text)) break
    // A sensitive category (the madrasa campaign in M0) gives nothing: an answer, not a failure.
    if (Date.now() - started > NO_IDEAS_AFTER_MS && NO_IDEAS.test(text)) {
      return { outcome: 'ok', detail: `Aucune idée : ${excerpt(text)}`, mode: null, ideas: [] }
    }
    if (Date.now() - started > RESULTS_WAIT_MS) return failed(`Pas de résultats en 2 min. ${excerpt(text)}`)
  }

  if (!zoneIsFrance(await page.getByRole('button').filter({ visible: true }).allInnerTexts())) {
    return failed(WRONG_ZONE_DETAIL)
  }

  await humanPause(page)
  await page.getByText(DOWNLOAD_BUTTON).filter({ visible: true }).first().click()
  const csv = page.locator(MENU_ITEMS).filter({ hasText: CSV_ITEM }).filter({ visible: true }).first()
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: DOWNLOAD_WAIT_MS }),
    csv.click({ force: true, timeout: 15_000 }),
  ])
  const parsed = parsePlannerExport(new Uint8Array(await readFile(await download.path())))
  return { outcome: 'ok', detail: null, mode: parsed.mode, ideas: parsed.ideas }
}

/** Waits for a control, stopping at the first sign-in page or challenge. */
async function waitFor(page: Page, target: Locator, what: string): Promise<PlannerAnswer | null> {
  const deadline = Date.now() + SCREEN_WAIT_MS
  for (;;) {
    const stop = await stopped(page)
    if (stop) return stop
    if ((await target.count()) > 0) return null
    if (Date.now() > deadline) return failed(`${what} introuvable : ${excerpt(await visibleText(page))}`)
    await page.waitForTimeout(POLL_MS)
  }
}

async function stopped(page: Page): Promise<PlannerAnswer | null> {
  if (isSignInPage(page.url())) return { outcome: 'login_required', detail: 'Google demande de se reconnecter.', mode: null, ideas: [] }
  const text = await visibleText(page)
  return isChallenge(text) ? { outcome: 'challenge', detail: excerpt(text), mode: null, ideas: [] } : null
}

/** A person reads before clicking: 0.8 to 2.5 s. */
function humanPause(page: Page): Promise<void> {
  return page.waitForTimeout(800 + Math.random() * 1_700)
}
