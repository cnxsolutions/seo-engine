// ─────────────────────────────────────────────────────────────────────────────
// The list of results of Google Maps, taken out of the page (F2, P9a)
// SEO Engine indexer - Runs INSIDE Chrome: no import, no outer constant.
// ─────────────────────────────────────────────────────────────────────────────

import type { PlaceRow } from './maps-screen.ts'

/** In the order shown. A result holds one link to its place, which carries its name; an advert says so in a label of its own, never in its name. */
export function collectResults(feed: Element): PlaceRow[] {
  return [...feed.children].flatMap((block) => {
    const link = block.querySelector('a[href*="/maps/place/"]')
    const href = link?.getAttribute('href')
    if (!link || !href) return []
    const isLabel = (text: string | null) => /^[^\p{L}]*(sponsorisée?s?|sponsored)[^\p{L}]*$/iu.test(text ?? '')
    const parts = [...block.querySelectorAll('*')]
    const written = parts.filter((part) => part.children.length === 0).map((part) => (part.textContent ?? '').trim())
    return [{
      name: (link.getAttribute('aria-label') ?? '').trim(),
      href,
      sponsored: parts.some((part) => isLabel(part.getAttribute('aria-label'))) || written.some(isLabel),
      stars: parts.map((part) => part.getAttribute('aria-label')).find((label) => /^\d[.,]\d\s*(étoile|star)/iu.test(label ?? '')) ?? null,
      website: block.querySelector('a[data-value="Site Web"], a[data-value="Website"]')?.getAttribute('href') ?? null,
      text: written.filter(Boolean).join(' | ').slice(0, 1_000),
    }]
  })
}

/** One result only: Maps opens its place instead of a list. */
export function collectOpenPlace(body: Element): Pick<PlaceRow, 'stars' | 'website' | 'text'> {
  const labels = [...body.querySelectorAll('[role="main"] [aria-label]')].map((part) => part.getAttribute('aria-label'))
  return {
    stars: labels.find((label) => /^\d[.,]\d\s*(étoile|star)/iu.test(label ?? '')) ?? null,
    website: body.querySelector('a[data-item-id="authority"]')?.getAttribute('href') ?? null,
    text: body.querySelector('[data-item-id^="phone:tel:"]')?.getAttribute('aria-label') ?? '',
  }
}
