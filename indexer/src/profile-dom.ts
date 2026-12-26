// ─────────────────────────────────────────────────────────────────────────────
// What the page holds, taken out as text (F1) — run INSIDE the page
// SEO Engine indexer - Handed to Playwright's evaluate(), and to jsdom in tests.
// ─────────────────────────────────────────────────────────────────────────────
//
// Each function is sent to the browser as source: it uses nothing but its
// argument. It leans on what Google needs itself (the number of a review, the
// address of a profile, the label of the stars), never on a class name, and
// decides nothing: profile-screen.ts reads what it returns.

import type { ListRow, ReviewBlock } from './profile-screen.ts'

export function collectRows(root: Element): ListRow[] {
  return [...root.querySelectorAll('tr')].flatMap((row) => {
    const link = [...row.querySelectorAll<HTMLAnchorElement>('a[href*="/profile?"]')].find((candidate) => candidate.querySelector('span'))
    if (!link) return []
    const [name, address] = [...link.querySelectorAll('span')].map((span) => span.textContent ?? '')
    const status = [...row.querySelectorAll('td')].flatMap((cell) => (cell.contains(link) ? [] : [(cell.textContent ?? '').trim()])).find((text) => /[a-zé]/i.test(text))
    return [{ href: link.getAttribute('href') ?? '', name: name ?? '', address: address ?? '', status: status ?? '' }]
  })
}

export function collectReviews(root: Element): ReviewBlock[] {
  return [...root.querySelectorAll('article')].flatMap((article) => {
    const key = article.querySelector('[data-review-id]')?.getAttribute('data-review-id')
    const stars = article.querySelector('[role="img"][aria-label]')
    if (!key || !stars) return []
    const author = article.querySelector('a[href*="/maps/contrib/"]')?.cloneNode(true) as Element | undefined
    author?.querySelectorAll('i').forEach((icon) => icon.remove())
    const head = stars.parentElement
    const body = [...(head?.parentElement?.children ?? [])].find((part) => part !== head && part.tagName === 'DIV')
    // A long review is there twice: cut short before its « Voir l'avis complet », then whole, hidden, with Google's own questions under it.
    const whole = body?.querySelector('[role="button"]')?.parentElement?.nextElementSibling
    const said = (whole ?? body)?.cloneNode(true) as Element | undefined
    if (whole) said?.querySelectorAll(':scope > div').forEach((question) => question.remove())
    said?.querySelectorAll('br').forEach((line) => line.replaceWith(' '))
    const answers = [...(article.parentElement?.querySelectorAll('button') ?? [])].map((button) => (button.textContent ?? '').trim())
    return [{
      key,
      author: author?.textContent ?? '',
      stars: stars.getAttribute('aria-label'),
      when: [...(head?.children ?? [])].filter((part) => part !== stars).map((part) => part.textContent ?? '').join(' '),
      text: said?.textContent ?? '',
      canReply: answers.some((label) => /^(répondre|reply)$/i.test(label)),
    }]
  })
}
