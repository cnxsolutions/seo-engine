// ─────────────────────────────────────────────────────────────────────────────
// The text of a written page, to be read before it is published (U4)
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────
//
// The page is HTML written by a model from what it read on other sites. It is
// never put in the console as HTML: what comes out of here is text, laid out by
// React, and links that only lead to http(s). A tag this reader does not know
// loses its shape, never its words.

import { decodeHtmlEntities } from '@/src/core/domain/text/text-utils'

export interface ReadingSpan {
  text: string
  strong: boolean
  href: string | null
}

export type ReadingLine = ReadingSpan[]

export type ReadingBlock =
  | { kind: 'heading'; level: number; line: ReadingLine }
  | { kind: 'paragraph'; line: ReadingLine }
  | { kind: 'list'; ordered: boolean; items: ReadingLine[] }
  | { kind: 'table'; head: ReadingLine[] | null; rows: ReadingLine[][] }

/** What is not text, then a tag with its attributes, then text. */
const TOKEN = /<!--[\s\S]*?-->|<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1\s*>|<(\/?)([a-z][a-z0-9]*)\b((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</gi
const HREF = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i
const BLOCKS = new Set(['address', 'article', 'aside', 'blockquote', 'dd', 'div', 'dl', 'dt', 'figcaption', 'figure', 'footer', 'header', 'li', 'main', 'nav', 'p', 'section', 'summary'])
const SPACE: ReadingSpan = { text: ' ', strong: false, href: null }

/** `base`: the address of the site, which completes the links written as paths. */
export function readPage(html: string, base: string | null): ReadingBlock[] {
  const blocks: ReadingBlock[] = []
  let line: ReadingLine = []
  let heading: number | null = null
  let href: string | null = null
  let strong = 0
  let list: { ordered: boolean; items: ReadingLine[] } | null = null
  let depth = 0
  let table: { head: ReadingLine[] | null; rows: ReadingLine[][] } | null = null
  let row: { cells: ReadingLine[]; titles: boolean } | null = null

  const endLine = () => {
    const read = tidy(line)
    line = []
    if (read.length === 0) return
    if (list) list.items.push(read)
    else blocks.push(heading === null ? { kind: 'paragraph', line: read } : { kind: 'heading', level: heading, line: read })
  }

  for (const [token, , closing, name, attributes] of html.matchAll(TOKEN)) {
    const tag = name?.toLowerCase()
    const opens = !closing
    if (!tag) {
      // A comment, a script or a drawing says nothing; anything else is text.
      if (token === '<' || !token.startsWith('<')) line.push({ text: decodeHtmlEntities(token), strong: strong > 0, href })
    } else if (tag === 'a') {
      href = opens ? safeLink(attributes, base) : null
    } else if (tag === 'strong' || tag === 'b') {
      strong = Math.max(0, strong + (opens ? 1 : -1))
    } else if (tag === 'br') {
      line.push(SPACE)
    } else if (tag === 'table') {
      endLine()
      if (table && (table.head || table.rows.length > 0)) blocks.push({ kind: 'table', ...table })
      table = opens ? { head: null, rows: [] } : null
      row = null
    } else if (tag === 'tr' && table) {
      if (row && row.cells.length > 0) {
        if (row.titles && !table.head && table.rows.length === 0) table.head = row.cells
        else table.rows.push(row.cells)
      }
      row = opens ? { cells: [], titles: true } : null
      line = []
    } else if ((tag === 'td' || tag === 'th') && row) {
      if (tag === 'td') row.titles = false
      if (!opens) row.cells.push(tidy(line))
      line = []
    } else if (/^h[1-6]$/.test(tag)) {
      endLine()
      heading = opens ? Number(tag[1]) : null
    } else if (tag === 'ul' || tag === 'ol') {
      endLine()
      depth = Math.max(0, depth + (opens ? 1 : -1))
      // A list within a list reads as more of its items.
      if (opens && !list) list = { ordered: tag === 'ol', items: [] }
      if (depth === 0 && list) {
        if (list.items.length > 0) blocks.push({ kind: 'list', ...list })
        list = null
      }
    } else if (BLOCKS.has(tag)) {
      if (row || (list && tag !== 'li')) line.push(SPACE)
      else endLine()
    }
  }
  endLine()
  if (list && list.items.length > 0) blocks.push({ kind: 'list', ...list })
  return blocks
}

/** One space between words, none at the ends, and one span as long as nothing changes. */
function tidy(line: ReadingLine): ReadingLine {
  const spans: ReadingLine = []
  for (const { text, strong, href } of line) {
    const last = spans.at(-1)
    const joined = text.replace(/\s+/g, ' ')
    const next = !last || last.text.endsWith(' ') ? joined.replace(/^ /, '') : joined
    if (!next) continue
    if (last && last.href === href && (last.strong === strong || next === ' ')) last.text += next
    else spans.push({ text: next, strong, href })
  }
  const last = spans.at(-1)
  if (last) last.text = last.text.trimEnd()
  return spans.filter(({ text }) => text)
}

function safeLink(attributes: string, base: string | null): string | null {
  const [, double, single] = HREF.exec(attributes) ?? []
  const written = decodeHtmlEntities(double ?? single ?? '').trim()
  if (!written) return null
  try {
    const url = new URL(written, base ?? undefined)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}
