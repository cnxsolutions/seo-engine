import { describe, expect, it } from 'vitest'
import type { SearchResearch } from '@/src/core/domain/serp/research'
import { describeCoverage, measureQuestionCoverage } from './question-coverage'
import { SECTIONED_FAQ, SECTIONED_HTML } from './sections.fixture'

function research(questions: string[]): SearchResearch {
  return {
    query: 'plombier Troyes',
    readAt: '2026-12-09T08:00:00.000Z',
    google: null,
    bing: null,
    competitors: [],
    medianWordCount: null,
    questions: questions.map((text) => ({ text, engine: 'google' as const })),
    relatedSearches: [],
    suggestions: [],
    vocabulary: [],
    failures: [],
  }
}

describe('measureQuestionCoverage — sur la page telle qu’elle sera publiée (SERP-5)', () => {
  it('aucune question lue : rien à contrôler', () => {
    expect(measureQuestionCoverage({ page: { faqItems: [] }, html: SECTIONED_HTML, excludedWords: [] })).toBeUndefined()
    expect(
      measureQuestionCoverage({ page: { faqItems: [], searchResearch: research([]) }, html: SECTIONED_HTML, excludedWords: [] })
    ).toBeUndefined()
  })

  it('lit les titres du HTML et les réponses de la FAQ', () => {
    const check = measureQuestionCoverage({
      page: {
        faqItems: SECTIONED_FAQ,
        searchResearch: research(['Quelles interventions pour un plombier ?', 'Intervenez-vous le dimanche ?', 'Combien coûte un plombier ?']),
        questionCoverage: [
          { question: 'Quelles interventions pour un plombier ?', heading: 'Nos interventions', skippedBecause: null },
          { question: 'Combien coûte un plombier ?', heading: 'Tarifs', skippedBecause: null },
        ],
      },
      html: SECTIONED_HTML,
      excludedWords: ['Troyes'],
    })
    expect(check?.questions.map((q) => q.status)).toEqual(['covered', 'covered', 'missing'])
    // « Tarifs » ne partage aucun mot avec « Combien coûte un plombier ? ».
    expect(check?.questions[2]).toMatchObject({ status: 'missing', cause: 'no-shared-word' })
    expect(check).toMatchObject({ applies: true, covered: 2, meetsThreshold: true, mode: 'observe' })
  })
})

describe('describeCoverage', () => {
  it('dit le compte, les seuils, et les questions sans section, comme une consigne', () => {
    const check = measureQuestionCoverage({
      page: { faqItems: [], searchResearch: research(['Combien coûte un plombier ?', 'Comment éviter le calcaire ?', 'Quel délai pour un devis ?']) },
      html: SECTIONED_HTML,
      excludedWords: [],
    })
    expect(check && describeCoverage(check)).toBe(
      '0 question(s) réellement posée(s) traitée(s) sur 3 (au moins 2 attendues), 0 écartée(s) (au plus 1) ; '
        + 'sans section qui y réponde : « Combien coûte un plombier ? », « Comment éviter le calcaire ? », « Quel délai pour un devis ? » '
        + "— chacune demande un titre H2 ou H3 qui y répond, suivi d'au moins 40 mots"
    )
  })
})
