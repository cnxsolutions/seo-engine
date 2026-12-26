// ─────────────────────────────────────────────────────────────────────────────
// The list of results of Google Maps, taken out of the page (F2)
// SEO Engine indexer - Runs INSIDE Chrome: no import, no outer constant.
// ─────────────────────────────────────────────────────────────────────────────

import type { ResultRow } from './maps-screen.ts'

/** In the order shown. A result holds one link to its place, which carries its name; an advert says so in a label of its own, never in its name. */
export function collectResults(feed: Element): ResultRow[] {
  return [...feed.children].flatMap((block) => {
    const link = block.querySelector('a[href*="/maps/place/"]')
    const href = link?.getAttribute('href')
    if (!link || !href) return []
    const isLabel = (text: string | null) => /^[^\p{L}]*(sponsorisée?s?|sponsored)[^\p{L}]*$/iu.test(text ?? '')
    const sponsored = [...block.querySelectorAll('*')].some((part) => isLabel(part.getAttribute('aria-label')) || (part.children.length === 0 && isLabel(part.textContent)))
    return [{ name: (link.getAttribute('aria-label') ?? '').trim(), href, sponsored }]
  })
}
