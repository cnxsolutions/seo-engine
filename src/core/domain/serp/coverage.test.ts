import { describe, expect, it } from 'vitest'
import {
  COVERAGE_ENFORCEMENT,
  checkQuestionCoverage,
  coverageBounds,
  readDeclaredCoverage,
  type CoverageInput,
  type DeclaredCoverage,
} from './coverage'
import type { ResearchQuestion } from './research'

const asked = [
  'Quel est le prix d’un plombier à Troyes ?',
  'Comment détecter une fuite d’eau ?',
  'Un plombier intervient-il le dimanche ?',
]

describe('readDeclaredCoverage — la couverture rendue par le rédacteur (SERP-4)', () => {
  it('une ligne par question posée, dans l’ordre de la consigne, quel que soit l’ordre de la réponse', () => {
    const coverage = readDeclaredCoverage(asked, [
      { question: 'Comment détecter une fuite d’eau ?', heading: 'Comment repérer une fuite d’eau chez soi ?', skippedBecause: '' },
      { question: 'Quel est le prix d’un plombier à Troyes ?', heading: '', skippedBecause: 'Aucun tarif dans les données fournies.' },
    ])

    expect(coverage).toEqual([
      { question: asked[0], heading: null, skippedBecause: 'Aucun tarif dans les données fournies.' },
      { question: asked[1], heading: 'Comment repérer une fuite d’eau chez soi ?', skippedBecause: null },
      // Ni reprise ni écartée : le L12b la comptera manquante.
      { question: asked[2], heading: null, skippedBecause: null },
    ])
  })

  it('reconnaît une question reprise avec d’autres mots, accents et casse compris', () => {
    const coverage = readDeclaredCoverage(asked, [
      { question: 'un plombier intervient il le DIMANCHE', heading: 'Intervention le dimanche' },
      { question: 'Le prix d’un plombier à Troyes ?', heading: 'Combien coûte un plombier à Troyes ?' },
    ])
    expect(coverage[0].heading).toBe('Combien coûte un plombier à Troyes ?')
    expect(coverage[2].heading).toBe('Intervention le dimanche')
  })

  it('un titre l’emporte sur un motif donné en même temps', () => {
    const [first] = readDeclaredCoverage(asked.slice(0, 1), [
      { question: asked[0], heading: 'Les tarifs', skippedBecause: 'pas de prix' },
    ])
    expect(first).toEqual({ question: asked[0], heading: 'Les tarifs', skippedBecause: null })
  })

  it('une réponse absente ou mal formée laisse chaque question sans titre ni motif', () => {
    for (const raw of [undefined, null, 'texte', {}, [null, 42, { question: asked[0] }]]) {
      expect(readDeclaredCoverage(asked, raw).every((entry) => !entry.heading && !entry.skippedBecause)).toBe(true)
    }
  })

  it('une même entrée ne couvre jamais deux questions', () => {
    const coverage = readDeclaredCoverage(
      ['Quel prix pour un plombier ?', 'Quel prix pour un plombier le week-end ?'],
      [{ question: 'Quel prix pour un plombier ?', heading: 'Les prix' }]
    )
    expect(coverage.filter((entry) => entry.heading)).toHaveLength(1)
  })
})

describe('checkQuestionCoverage — chaque question traitée, écartée ou manquante (SERP-5)', () => {
  const questions: ResearchQuestion[] = [
    { text: 'Quel est le prix d’un plombier à Troyes ?', engine: 'google' },
    { text: 'Comment détecter une fuite d’eau ?', engine: 'google' },
    { text: 'Un plombier intervient-il le dimanche ?', engine: 'bing' },
  ]
  const outline = [
    { level: 2, text: 'Combien coûte un plombier à Troyes', words: 120 },
    { level: 2, text: 'Repérer une fuite d’eau avant les dégâts', words: 85 },
    { level: 3, text: 'Le compteur, premier indice', words: 30 },
    { level: 2, text: 'Questions fréquentes', words: 0 },
    { level: 3, text: 'Un plombier intervient-il le dimanche ?', words: 22 },
  ]
  const declared: DeclaredCoverage[] = [
    { question: questions[0].text, heading: 'Combien coûte un plombier à Troyes', skippedBecause: null },
    { question: questions[1].text, heading: 'Repérer une fuite d’eau avant les dégâts', skippedBecause: null },
    { question: questions[2].text, heading: 'Un plombier intervient-il le dimanche ?', skippedBecause: null },
  ]
  const base: CoverageInput = {
    questions,
    declared,
    outline,
    faq: [{ question: 'Un plombier intervient-il le dimanche ?', answerWords: 48 }],
    excludedWords: ['Troyes', 'Plomberie Dupont'],
  }

  it('un titre déclaré, présent, qui parle de la question et ouvre 40 mots au moins : traitée', () => {
    const check = checkQuestionCoverage(base)
    expect(check.questions.map((q) => q.status)).toEqual(['covered', 'covered', 'covered'])
    expect(check).toMatchObject({ applies: true, total: 3, covered: 3, skipped: 0, missing: 0, meetsThreshold: true })
    // La FAQ compte par sa réponse (48 mots), pas par la section HTML du titre (22).
    expect(check.questions[2]).toMatchObject({ status: 'covered', heading: 'Un plombier intervient-il le dimanche ?', declared: true, engine: 'bing' })
  })

  it('le titre déclaré absent de la page : manquante, et le titre déclaré reste lisible', () => {
    const check = checkQuestionCoverage({
      ...base,
      declared: [{ ...declared[0], heading: 'Nos tarifs à Troyes' }, declared[1], declared[2]],
    })
    expect(check.questions[0]).toMatchObject({ status: 'missing', cause: 'heading-not-found', heading: 'Nos tarifs à Troyes' })
  })

  it('un titre qui ne partage avec la question que la ville ou un mot interrogatif ne la couvre pas', () => {
    const check = checkQuestionCoverage({
      ...base,
      questions: [{ text: 'Combien coûte un plombier à Troyes ?', engine: 'google' }],
      outline: [{ level: 2, text: 'Combien de temps à Troyes', words: 90 }],
      faq: [],
      declared: [{ question: 'Combien coûte un plombier à Troyes ?', heading: 'Combien de temps à Troyes', skippedBecause: null }],
    })
    expect(check.questions[0]).toMatchObject({ status: 'missing', cause: 'no-shared-word', heading: 'Combien de temps à Troyes' })
  })

  it('un titre déclaré qui ne tient pas, mais un autre titre reprend la question : traitée', () => {
    const check = checkQuestionCoverage({
      ...base,
      outline: [...outline, { level: 2, text: 'Quel est le prix d’un plombier ?', words: 70 }],
      declared: [{ ...declared[0], heading: 'Nos tarifs' }, declared[1], declared[2]],
    })
    expect(check.questions[0]).toMatchObject({ status: 'covered', heading: 'Quel est le prix d’un plombier ?', declared: false })
  })

  it('une section de moins de 40 mots ne répond pas', () => {
    const check = checkQuestionCoverage({
      ...base,
      outline: outline.map((entry) => (entry.level === 2 && entry.text.startsWith('Repérer') ? { ...entry, words: 25 } : entry)),
    })
    expect(check.questions[1]).toMatchObject({ status: 'missing', cause: 'section-too-short' })
  })

  it('un motif d’écart non vide : écartée', () => {
    const check = checkQuestionCoverage({
      ...base,
      declared: [declared[0], declared[1], { question: questions[2].text, heading: null, skippedBecause: 'Le site ne dit rien des dimanches.' }],
    })
    expect(check.questions[2]).toMatchObject({ status: 'skipped', reason: 'Le site ne dit rien des dimanches.' })
    expect(check).toMatchObject({ covered: 2, skipped: 1, missing: 0, meetsThreshold: true })
  })

  it('non déclarée mais reprise par un titre de la page : traitée ; sinon manquante', () => {
    const check = checkQuestionCoverage({ ...base, declared: [declared[0], declared[1]] })
    expect(check.questions[2]).toMatchObject({ status: 'covered', declared: false })

    const without = checkQuestionCoverage({ ...base, declared: [declared[0], declared[1]], faq: [], outline: outline.slice(0, 3) })
    expect(without.questions[2]).toMatchObject({ status: 'missing', cause: 'not-declared', heading: null })
  })

  it('non déclarée, reprise par un titre trop court : la cause dite est la section trop courte', () => {
    const check = checkQuestionCoverage({
      ...base,
      declared: [declared[0], declared[1]],
      faq: [{ question: 'Un plombier intervient-il le dimanche ?', answerWords: 23 }],
    })
    expect(check.questions[2]).toMatchObject({ status: 'missing', cause: 'section-too-short', heading: 'Un plombier intervient-il le dimanche ?' })
  })

  it('seuil de départ : 2/3 traitées et 1/3 écartées au plus', () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ text: `Question sur le thème numéro${i} ?`, engine: 'google' as const }))
    const sections = six.map((q, i) => ({ level: 2, text: `Le thème numéro${i}`, words: 60 }))
    const declare = (covered: number, skipped: number): DeclaredCoverage[] =>
      six.map((q, i) => ({
        question: q.text,
        heading: i < covered ? `Le thème numéro${i}` : null,
        skippedBecause: i >= covered && i < covered + skipped ? 'Hors sujet.' : null,
      }))
    const run = (covered: number, skipped: number) =>
      checkQuestionCoverage({ questions: six, declared: declare(covered, skipped), outline: sections.slice(0, covered), faq: [], excludedWords: [] })

    expect(run(4, 2)).toMatchObject({ covered: 4, skipped: 2, meetsThreshold: true })
    expect(run(4, 0)).toMatchObject({ missing: 2, meetsThreshold: true })
    expect(run(3, 3)).toMatchObject({ meetsThreshold: false })
    expect(run(3, 0)).toMatchObject({ missing: 3, meetsThreshold: false })
    expect(coverageBounds(6)).toEqual({ minCovered: 4, maxSkipped: 2 })
    expect(coverageBounds(5)).toEqual({ minCovered: 4, maxSkipped: 1 })
  })

  it('moins de 3 questions : mesurée, mais aucune règle', () => {
    const check = checkQuestionCoverage({ ...base, questions: questions.slice(0, 2), outline: [], faq: [] })
    expect(check).toMatchObject({ applies: false, missing: 2, meetsThreshold: true })
  })

  it('observée par défaut, tant que le L12d ne l’a pas rendue bloquante', () => {
    expect(COVERAGE_ENFORCEMENT).toBe('observe')
    expect(checkQuestionCoverage(base).mode).toBe('observe')
    expect(checkQuestionCoverage({ ...base, mode: 'block' }).mode).toBe('block')
  })
})
