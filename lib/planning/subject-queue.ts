// ─────────────────────────────────────────────────────────────────────────────
// The next subjects of a campaign (M5, PLAN-1, PLAN-4, PLAN-7)
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────
//
// A page starts from a subject the operator validated, best score first. Before
// it takes a day of the calendar, the subject is confronted with the site as it
// is now (coverage.ts, the rule of the « Mots-clés » screen): a page published
// since the research may carry it. Such a subject leaves the queue, and the
// next one takes its place. An empty queue plans nothing: no subject is made up.

import type { StoredSubject } from '@/lib/keywords/campaign-store'
import type { Coverage } from '@/lib/keywords/coverage'

export interface PlannableSubject
  extends Pick<StoredSubject, 'id' | 'main_keyword' | 'intent' | 'volume_low' | 'volume_high' | 'volume_source' | 'score'> {
  /** The other searches it answers, most searched first. */
  variants: string[]
  /** A subject only proposed serves a client request that names it, nothing else. */
  validated: boolean
}

/** What the planner asks of the site and of the language, read once (planningReader). */
export interface SubjectReader {
  sameSearch(a: string, b: string): boolean
  coverageOf(subject: { main: string; variants: readonly string[] }): Coverage
}

export interface CoveredSubject {
  subject: PlannableSubject
  path: string
  evidence: string[]
}

export interface SubjectChoice {
  chosen: PlannableSubject[]
  /** Met on the way: a page of the site already carries them. */
  covered: CoveredSubject[]
}

/**
 * The best free subjects of the queue, `count` at most, in its order.
 *
 * `taken` are the searches other pages of the cycle already aim at: a subject
 * that asks the same one waits, it is not covered yet.
 */
export function chooseSubjects(input: {
  queue: readonly PlannableSubject[]
  count: number
  taken: readonly string[]
  reader: SubjectReader
}): SubjectChoice {
  const { reader } = input
  const taken = [...input.taken]
  const choice: SubjectChoice = { chosen: [], covered: [] }

  for (const subject of input.queue) {
    if (choice.chosen.length >= input.count) break
    if (!subject.validated || taken.some((keyword) => reader.sameSearch(keyword, subject.main_keyword))) continue

    const { coveredBy, evidence } = reader.coverageOf({ main: subject.main_keyword, variants: subject.variants })
    if (coveredBy) {
      choice.covered.push({ subject, path: coveredBy, evidence })
      continue
    }
    choice.chosen.push(subject)
    taken.push(subject.main_keyword)
  }
  return choice
}

/** The subject a client request asks for: its main keyword first, else one of its variants. */
export function subjectOfRequest(
  keyword: string,
  queue: readonly PlannableSubject[],
  sameSearch: SubjectReader['sameSearch']
): PlannableSubject | null {
  return (
    queue.find((subject) => sameSearch(subject.main_keyword, keyword)) ??
    queue.find((subject) => subject.variants.some((variant) => sameSearch(variant, keyword))) ??
    null
  )
}
