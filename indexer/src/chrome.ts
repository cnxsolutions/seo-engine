// ─────────────────────────────────────────────────────────────────────────────
// The one Chrome of the indexer — opened the same way for every action
// SEO Engine indexer - Search Console (L10), the Keyword Planner (M3), the profiles
// (F1) and Google Maps, signed out, in a folder of its own (F2).
// ─────────────────────────────────────────────────────────────────────────────
//
// What the trials taught (05/12 and 22/12/2026), and why it is written once:
//
//   - Google Chrome (`channel: 'chrome'`), WITH a window on the virtual screen
//     (Xvfb, entry.sh), without the « controlled by automation » flag: a
//     headless or flagged browser is what Google's checks look for.
//   - One fresh browser per action, closed after: a few actions a day do not
//     justify keeping Chrome in memory on a shared VPS.
//   - One profile, one browser at a time (server.ts holds the lock).

import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type BrowserContext, type Page } from 'playwright-core'

export interface DriverOptions {
  /** The Chrome profile holding the Google session (volume, mode 700). */
  profileDir: string
  /** Screenshots of every answer but a success, to fix the patterns when Google changes its screen. */
  screensDir: string
}

const KEPT_SCREENSHOTS = 30

export async function openChrome(profileDir: string, options: { acceptDownloads?: boolean; locale?: string; timezoneId?: string } = {}): Promise<BrowserContext> {
  releaseStaleLock(profileDir)
  return chromium.launchPersistentContext(profileDir, {
    channel: 'chrome',
    headless: false,
    viewport: null,
    ...options,
    acceptDownloads: options.acceptDownloads ?? false,
    // --no-sandbox: Chrome's sandbox needs user namespaces, which Docker's
    // default seccomp profile refuses. The browser only ever opens Google's
    // own tools, and the container drops every capability.
    args: ['--no-sandbox', '--disable-blink-features=AutomationControlled', '--window-position=0,0', '--window-size=1366,900', '--lang=fr-FR'],
    ignoreDefaultArgs: ['--enable-automation'],
  })
}

/** Only VISIBLE text: Google's pages hold hidden answers before anything happens. */
export async function visibleText(page: Page): Promise<string> {
  return page.locator('body').innerText({ timeout: 5_000 }).catch(() => '')
}

export async function keepScreenshot(page: Page, screensDir: string, label: string): Promise<void> {
  try {
    await page.screenshot({ path: join(screensDir, `${Date.now()}-${label}.png`) })
    const files = readdirSync(screensDir).filter((name) => name.endsWith('.png')).sort()
    for (const old of files.slice(0, Math.max(0, files.length - KEPT_SCREENSHOTS))) rmSync(join(screensDir, old), { force: true })
  } catch {
    // A screenshot is a help for later, never a reason to change the answer.
  }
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
