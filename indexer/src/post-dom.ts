// ─────────────────────────────────────────────────────────────────────────────
// The posts of the list, taken out of the page (F3)
// SEO Engine indexer - Runs INSIDE Chrome: no import, no outer constant.
// ─────────────────────────────────────────────────────────────────────────────

import type { PostBlock } from './post-screen.ts'

/** The menu of a post carries its number too: only the block that shows it counts. Its text is the longest one in it. */
export function collectPosts(body: Element): PostBlock[] {
  return [...body.querySelectorAll('[data-post-name]')].flatMap((block) => {
    if (block.getAttribute('role') === 'menuitem') return []
    const texts = [...block.querySelectorAll('*')]
      .filter((part) => part.getAttribute('aria-hidden') !== 'true' && [...part.children].every((child) => child.tagName === 'BR' || child.tagName === 'A'))
      .map((part) => {
        const copy = part.cloneNode(true) as Element
        copy.querySelectorAll('br').forEach((line) => line.replaceWith('\n'))
        return (copy.textContent ?? '').trim()
      })
      .filter(Boolean)
    const text = texts.reduce((longest, one) => (one.length > longest.length ? one : longest), '')
    return [{ name: block.getAttribute('data-post-name') ?? '', text, around: texts.filter((one) => one !== text && !text.includes(one)).join('\n') }]
  })
}
