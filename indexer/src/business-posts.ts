// ─────────────────────────────────────────────────────────────────────────────
// Reading the posts of a Google profile, and adding one (F3, POST-1, POST-3)
// SEO Engine indexer - The Playwright driver, as walked in the trials of 26/12/2026.
// ─────────────────────────────────────────────────────────────────────────────
//
// A post is public at once and carries the name of the business. So: everything
// typed is read back before « Post » is pressed, it is pressed ONCE, and from
// that moment the answer says so (`clicked`) whatever happens next: the engine
// never sends again what may already be online (R5).

import type { Page } from 'playwright-core'
import { onPage, open, pause, POLL_MS, Stopped, until } from './business-page.ts'
import { visibleText, type DriverOptions } from './chrome.ts'
import { collectPosts } from './post-dom.ts'
import { ADD_A_POST, addPostScreen, LEARN_MORE, NO_BUTTON_YET, OPEN_BUTTON_FIELDS, postsScreen, readPost, SEND, type OnlinePost, type PostDraft, type PostsAnswer, type PublishAnswer } from './post-screen.ts'
import { excerpt } from './screen.ts'

const FIELD_WAIT_MS = 10_000
/** The form closes by itself once Google took the post. */
const SENT_WAIT_MS = 25_000
/** A new post takes a few seconds to join the list. */
const LISTED_WAIT_MS = 30_000

export const listPosts = (listing: string, options: DriverOptions): Promise<PostsAnswer> =>
  onPage<PostsAnswer>(options, 'posts', async (page) => ({ outcome: 'ok', detail: null, posts: await readPosts(page, listing) }), (outcome, detail) => ({ outcome, detail, posts: [] }))

export function publishPost(listing: string, draft: PostDraft, options: DriverOptions): Promise<PublishAnswer> {
  let clicked = false
  return onPage<PublishAnswer>(options, 'post', async (page) => {
    const before = new Set((await readPosts(page, listing)).map(({ id }) => id))
    await fillForm(page, listing, draft)

    const send = page.getByRole('button', { name: SEND }).filter({ visible: true })
    if ((await send.count()) !== 1 || !(await send.isEnabled())) throw new Stopped('failed', 'Le bouton « Post » n’est pas là où il devrait être.')
    await pause(page)
    clicked = true
    await send.click()
    const closed = await page.locator('textarea').first().waitFor({ state: 'hidden', timeout: SENT_WAIT_MS }).then(() => true, () => false)
    const said = closed ? null : `Le formulaire est resté ouvert. ${excerpt(await visibleText(page))}`

    const deadline = Date.now() + LISTED_WAIT_MS
    for (;;) {
      const posts = await readPosts(page, listing)
      if (posts.some(({ id }) => !before.has(id)) || Date.now() > deadline) return { outcome: 'ok', detail: said, clicked, posts }
      await page.waitForTimeout(POLL_MS * 6)
    }
  }, (outcome, detail) => ({ outcome, detail, clicked, posts: [] }))
}

async function readPosts(page: Page, listing: string): Promise<OnlinePost[]> {
  await open(page, postsScreen(listing))
  await until(page, 'Les posts', async () => (ADD_A_POST.test(await visibleText(page)) ? true : null))
  // The button comes first, the posts a moment later; a profile without any has none to wait for.
  await page.locator('[data-post-name]').first().waitFor({ timeout: 5_000 }).catch(() => undefined)
  return (await page.locator('body').evaluate(collectPosts)).flatMap((block) => readPost(block) ?? [])
}

async function fillForm(page: Page, listing: string, { text, link }: PostDraft): Promise<void> {
  await pause(page)
  await open(page, addPostScreen(listing))
  const field = page.locator('textarea').filter({ visible: true }).first()
  await until(page, 'Le formulaire', async () => ((await field.count()) > 0 ? true : null))
  await pause(page)
  await field.fill(text)

  await page.getByRole('button', { name: OPEN_BUTTON_FIELDS }).filter({ visible: true }).first().click({ timeout: FIELD_WAIT_MS })
  await pause(page)
  await page.getByRole('button', { name: NO_BUTTON_YET }).filter({ visible: true }).first().click({ timeout: FIELD_WAIT_MS })
  await page.getByRole('menuitem', { name: LEARN_MORE }).filter({ visible: true }).first().click({ timeout: FIELD_WAIT_MS })
  const address = page.locator('input[type="url"]').filter({ visible: true }).first()
  await address.fill(link, { timeout: FIELD_WAIT_MS })
  await pause(page)

  if ((await field.inputValue()) !== text || (await address.inputValue()) !== link) throw new Stopped('failed', 'Le formulaire n’a pas gardé le texte ou le lien : rien n’est parti.')
}
