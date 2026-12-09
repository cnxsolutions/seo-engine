// ─────────────────────────────────────────────────────────────────────────────
// Question coverage, measured on the page as it will ship (SERP-5)
// SEO Engine - Post-generation pipeline
// ─────────────────────────────────────────────────────────────────────────────
//
// The verdict itself lives in the domain (checkQuestionCoverage); this module
// only reads the page for it — its research sheet, what the writer declared,
// its headings and its FAQ — and words the verdict for a log line and for the
// gate. Observed until L12d (décision 35): measured, logged, stored with the
// page, never a refusal.

import type { GeneratedPage } from '@/lib/ai/openai'
import {
  COVERAGE_RULES,
  checkQuestionCoverage,
  coverageBounds,
  type CoverageCheck,
  type CoverageMode,
} from '@/src/core/domain/serp/coverage'
import { extractSections, toFaqAnswers, toOutline } from './sections'

export function measureQuestionCoverage(opts: {
  page: Pick<GeneratedPage, 'searchResearch' | 'questionCoverage' | 'faqItems'>
  /** The page as it will ship: linked and pruned. */
  html: string
  /** Towns of the campaign and the business name. */
  excludedWords: readonly string[]
  mode?: CoverageMode
}): CoverageCheck | undefined {
  const questions = opts.page.searchResearch?.questions ?? []
  // No question read (no SerpApi key, quota, outage): nothing was asked of the
  // writer, and nothing is checked (§ 3.10).
  if (questions.length === 0) return undefined

  return checkQuestionCoverage({
    questions,
    declared: opts.page.questionCoverage ?? [],
    outline: toOutline(extractSections(opts.html)),
    faq: toFaqAnswers(opts.page.faqItems),
    excludedWords: opts.excludedWords,
    mode: opts.mode,
  })
}

/**
 * The verdict in one French sentence, written as the correction it asks for:
 * in blocking mode it becomes the revision feedback, like every gate message.
 */
export function describeCoverage(check: CoverageCheck): string {
  const { minCovered, maxSkipped } = coverageBounds(check.total)
  const missing = check.questions.filter((question) => question.status === 'missing').map((question) => `« ${question.question} »`)
  const parts = [
    `${check.covered} question(s) réellement posée(s) traitée(s) sur ${check.total} (au moins ${minCovered} attendues), `
      + `${check.skipped} écartée(s) (au plus ${maxSkipped})`,
  ]
  if (missing.length > 0) {
    parts.push(
      `sans section qui y réponde : ${missing.join(', ')} — chacune demande un titre H2 ou H3 qui y répond, `
        + `suivi d'au moins ${COVERAGE_RULES.minSectionWords} mots`
    )
  }
  return parts.join(' ; ')
}
