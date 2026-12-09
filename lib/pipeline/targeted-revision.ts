// ─────────────────────────────────────────────────────────────────────────────
// Targeted revision (SERP-6, décision 37 ; docs/cadrage.md § 3.12)
// SEO Engine - Post-generation pipeline
// Add what a refused page lacks, and touch nothing else
// ─────────────────────────────────────────────────────────────────────────────
//
// A page refused because it is short (and, once L12d makes the coverage rule
// blocking, because it leaves real questions unanswered) does not need a whole
// new page: it needs the sections it is missing. A full rewrite answered the
// shortfall with a different page — new headings, new angle — that was often
// short again, three times in a row (07-08/12/2026).
//
// This module decides WHEN a refusal is answered that way and WHERE the added
// sections go. Asking the model lives in lib/ai/section-revision.ts. Any other
// refusal — a duplicate, a title or meta too close, a broken schema — is still
// a full rewrite: no added section fixes it.

import { normalizeForMatch } from '@/src/core/domain/text/text-utils'
import type { CoverageCheck } from '@/src/core/domain/serp/coverage'
import { reasonCode } from './regeneration'
import { extractSections, findFaqSection, type HtmlSection } from './sections'
import { countHtmlWords, type LengthMeasurement } from './word-count'

/** The page is short: the pipeline's measurement, or the quality validator's. */
const LENGTH_CODES: ReadonlySet<string> = new Set(['LENGTH_BELOW_TARGET', 'WORD_COUNT_TOO_LOW'])

/** Real questions without a section. Blocking only from L12d on (décision 35). */
const COVERAGE_CODE = 'QUESTION_COVERAGE_LOW'

/** Below this, a revision is not worth a call: ask for at least this much. */
const MIN_ADDED_WORDS = 150

/** How many of the shortest sections the model is pointed at. */
const THIN_SECTIONS = 2

/** An added section shorter than this is a heading and a sentence, not content. */
const MIN_SECTION_BODY_WORDS = 20

/**
 * Reviews and testimonials are never pointed at: more words there can only be
 * invented reviews, which FACTUAL_INTEGRITY_RULES forbid (recette du 09/12 :
 * « Avis et retours de nos clients Troyes » proposé).
 */
const NOT_TO_DEVELOP = /\b(avis|temoignages?|retours? (de |des )?clients?)\b/

export interface RevisionGaps {
  /** Words to add to reach the target; 0 when the length is not at fault. */
  missingWords: number
  /** The shortest content sections, FAQ and closing section excluded: where to go deeper. */
  thinSections: string[]
  /** Questions with no section that answers them, in the order of the research sheet. */
  questions: string[]
}

/**
 * What a targeted revision must add, or null when the refusal calls for a full
 * rewrite.
 *
 * EVERY blocking reason must be one a section fixes: a page refused for its
 * length AND a duplicate title would still be refused for the title after the
 * sections are added, and the attempt would be spent for nothing.
 */
export function planTargetedRevision(opts: {
  reasons: readonly string[]
  measurement: LengthMeasurement
  coverage?: CoverageCheck
  /** The page as the model wrote it, before linking. */
  html: string
  faqQuestions: readonly string[]
}): RevisionGaps | null {
  const codes = opts.reasons.map(reasonCode)
  if (codes.length === 0 || !codes.every((code) => LENGTH_CODES.has(code) || code === COVERAGE_CODE)) return null

  const lengthAtFault = codes.some((code) => LENGTH_CODES.has(code))
  const shortfall = opts.measurement.target - opts.measurement.measured
  const missingWords = lengthAtFault ? Math.ceil(Math.max(MIN_ADDED_WORDS, shortfall) / 50) * 50 : 0

  const questions = codes.includes(COVERAGE_CODE)
    ? (opts.coverage?.questions ?? []).filter((question) => question.status === 'missing').map((question) => question.question)
    : []

  if (missingWords === 0 && questions.length === 0) return null

  return {
    missingWords,
    thinSections: lengthAtFault ? thinSections(opts.html, opts.faqQuestions) : [],
    questions,
  }
}

/**
 * The shortest H2 sections, where depth is most plainly missing. The FAQ and
 * the closing section — the last H2 that is not the FAQ, the call to action
 * whether it comes after the FAQ or right before it — are not content to
 * develop (recette du 09/12 : « Prendre rendez-vous pour une démo » proposé),
 * nor are reviews.
 */
function thinSections(html: string, faqQuestions: readonly string[]): string[] {
  const sections = extractSections(html)
  const faq = findFaqSection(sections, faqQuestions)
  const content = sections.filter((section) => section.level === 2 && section.start !== faq?.start)
  const closing = content[content.length - 1]

  return content
    .filter((section) => section !== closing && !NOT_TO_DEVELOP.test(normalizeForMatch(section.text)))
    .sort((a, b) => a.words - b.words || a.start - b.start)
    .slice(0, THIN_SECTIONS)
    .map((section) => section.text)
}

// ─── Insertion ──────────────────────────────────────────────────────────────

export interface ProposedSection {
  /** An existing H2 or H3: the section goes at the end of what it opens. */
  after: string
  html: string
  /** The question it answers, when it answers one. */
  question?: string
}

export interface InsertedSection {
  heading: string
  level: number
  question?: string
  /** After its heading, or before the FAQ (or at the end) when that heading was not found. */
  placement: 'after' | 'before-faq' | 'end'
}

export interface InsertionResult {
  html: string
  inserted: InsertedSection[]
  refused: Array<{ after: string; reason: string }>
}

/**
 * Inserts each proposed section where it belongs, and nothing else changes.
 *
 * - After an H2: at the end of that H2's section, sub-sections included.
 * - An H2 after an H3: at the end of the H3's parent H2 — placed right after
 *   the H3, it would adopt that H2's remaining H3 as its own.
 * - Heading not found, or inside the FAQ: before the FAQ (§ 3.12); a page
 *   without a FAQ takes it at the end. The FAQ itself never grows: its
 *   questions must stay those of `faqItems` and of the FAQPage schema.
 *
 * A proposal is refused, not repaired, when it is not a section: no H2/H3 at
 * its head, an H1, a heading level the page's hierarchy cannot take, a heading
 * the page already has, or a body too short to say anything. Links are
 * unwrapped: an added section cites nothing the pipeline has not checked.
 */
export function insertSections(
  html: string,
  proposed: readonly ProposedSection[],
  faqQuestions: readonly string[]
): InsertionResult {
  let current = html || ''
  const inserted: InsertedSection[] = []
  const refused: InsertionResult['refused'] = []

  for (const proposal of proposed) {
    const section = cleanSection(proposal.html)
    const sections = extractSections(current)
    const problem = section.problem ?? duplicateHeading(section.heading, sections)
    if (problem) {
      refused.push({ after: proposal.after, reason: problem })
      continue
    }

    const { index, placement } = insertionPoint(sections, proposal.after, section.level, faqQuestions, current.length)
    current = `${current.slice(0, index)}\n${section.html}\n${current.slice(index)}`
    inserted.push({
      heading: section.heading,
      level: section.level,
      ...(proposal.question ? { question: proposal.question } : {}),
      placement,
    })
  }

  return { html: current, inserted, refused }
}

interface CleanSection {
  html: string
  heading: string
  level: number
  problem: string | null
}

function cleanSection(raw: string): CleanSection {
  const html = (raw || '')
    .replace(/<(script|style|iframe|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?a\b[^>]*>/gi, '')
    .trim()

  const sections = extractSections(html)
  const head = sections[0]
  const refuse = (problem: string): CleanSection => ({ html, heading: head?.text ?? '', level: head?.level ?? 0, problem })

  if (!head || head.start !== 0 || (head.level !== 2 && head.level !== 3)) {
    return refuse('ne commence pas par un titre H2 ou H3')
  }
  if (sections.some((section) => section.level === 1 || section.level > 3)) return refuse('contient un titre hors H2 et H3')
  if (head.level === 3 && sections.some((section) => section.level === 2)) return refuse('un H2 sous un H3')
  if (countHtmlWords(html.slice(head.bodyStart)) < MIN_SECTION_BODY_WORDS) return refuse('trop courte')

  return { html, heading: head.text, level: head.level, problem: null }
}

function duplicateHeading(heading: string, sections: readonly HtmlSection[]): string | null {
  const key = normalizeForMatch(heading)
  return sections.some((section) => normalizeForMatch(section.text) === key) ? 'titre déjà présent dans la page' : null
}

function insertionPoint(
  sections: readonly HtmlSection[],
  after: string,
  level: number,
  faqQuestions: readonly string[],
  length: number
): { index: number; placement: InsertedSection['placement'] } {
  const faq = findFaqSection(sections, faqQuestions)
  const inFaq = (section: HtmlSection): boolean => Boolean(faq && section.start >= faq.start && section.start < faq.end)
  const key = normalizeForMatch(after)
  const anchor = sections.find(
    (section) => (section.level === 2 || section.level === 3) && normalizeForMatch(section.text) === key && !inFaq(section)
  )

  if (anchor) {
    if (level === 2 && anchor.level === 3) {
      const parent = sections.filter((section) => section.level === 2 && section.start < anchor.start).pop()
      return { index: parent?.end ?? anchor.end, placement: 'after' }
    }
    return { index: anchor.end, placement: 'after' }
  }

  return faq ? { index: faq.start, placement: 'before-faq' } : { index: length, placement: 'end' }
}
