// ─────────────────────────────────────────────────────────────────────────────
// Page sections
// SEO Engine - Post-generation pipeline
// The headings of a page, what each one opens, and where that ends
// ─────────────────────────────────────────────────────────────────────────────
//
// One reading, two consumers: the question coverage check (SERP-5) measures
// what follows each heading, and the targeted revision (SERP-6) inserts a
// section at the end of the one it is told to follow. Generated pages are a
// flat fragment — headings and their paragraphs, no wrapper — so a heading is
// the only boundary there is to know.

import { normalizeForMatch } from '@/src/core/domain/text/text-utils'
import type { FaqAnswer, OutlineEntry } from '@/src/core/domain/serp/coverage'
import { countHtmlWords, countWords, decodeEntities } from './word-count'

export interface HtmlSection {
  level: number
  text: string
  /** Index of the opening `<hN`. */
  start: number
  /** Index right after the closing `</hN>`. */
  bodyStart: number
  /** Index of the next heading of the same or a higher level, or the end of the HTML. */
  end: number
  /** Words between `bodyStart` and `end`, sub-headings included. */
  words: number
}

export function extractSections(html: string): HtmlSection[] {
  const source = html || ''
  const pattern = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi
  const headings: Array<Omit<HtmlSection, 'end' | 'words'>> = []
  let match: RegExpExecArray | null

  while ((match = pattern.exec(source)) !== null) {
    headings.push({
      level: Number(match[1]),
      text: headingText(match[2]),
      start: match.index,
      bodyStart: match.index + match[0].length,
    })
  }

  return headings.map((heading, index) => {
    const next = headings.slice(index + 1).find((other) => other.level <= heading.level)
    const end = next ? next.start : source.length
    return { ...heading, end, words: countHtmlWords(source.slice(heading.bodyStart, end)) }
  })
}

/** The H2 and H3 of the page, as the coverage check reads them. */
export function toOutline(sections: readonly HtmlSection[]): OutlineEntry[] {
  return sections
    .filter((section) => section.level === 2 || section.level === 3)
    .map(({ level, text, words }) => ({ level, text, words }))
}

export function toFaqAnswers(faqItems: ReadonlyArray<{ q?: string; a?: string }> | undefined): FaqAnswer[] {
  return (faqItems ?? [])
    .filter((item) => typeof item?.q === 'string' && item.q.trim())
    .map((item) => ({ question: item.q as string, answerWords: countWords(item.a ?? '') }))
}

const FAQ_HEADING = /\b(faq|foire aux questions|questions? frequentes?)\b/

/**
 * The FAQ's H2: named as one (« FAQ : … », « Questions fréquentes… », « Foire
 * aux questions »), or opening at least two H3 that are questions of
 * `faqItems`. Null when the page has none.
 */
export function findFaqSection(
  sections: readonly HtmlSection[],
  faqQuestions: readonly string[]
): HtmlSection | null {
  const asked = new Set(faqQuestions.map(normalizeForMatch).filter(Boolean))

  return (
    sections.find((section) => {
      if (section.level !== 2) return false
      if (FAQ_HEADING.test(normalizeForMatch(section.text))) return true
      const children = sections.filter(
        (child) => child.level === 3 && child.start > section.start && child.start < section.end
      )
      return children.filter((child) => asked.has(normalizeForMatch(child.text))).length >= 2
    }) ?? null
  )
}

function headingText(inner: string): string {
  return decodeEntities(inner.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}
