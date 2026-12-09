import { describe, expect, it } from 'vitest'
import { checkQuestionCoverage } from '@/src/core/domain/serp/coverage'
import { extractSections } from './sections'
import { SECTIONED_FAQ, SECTIONED_HTML, filler } from './sections.fixture'
import { insertSections, planTargetedRevision } from './targeted-revision'
import { measureLength } from './word-count'

const FAQ_QUESTIONS = SECTIONED_FAQ.map((item) => item.q)
const short = measureLength({ html: SECTIONED_HTML, target: 1000 })
const LENGTH = [
  `LENGTH_BELOW_TARGET: ${short.measured} mots mesures pour une cible de 1000`,
  'WORD_COUNT_TOO_LOW: Word count is below minimum (700)',
]

describe('planTargetedRevision — compléter, ou réécrire (SERP-6)', () => {
  it('une page refusée pour sa seule longueur : les mots manquants et les sections les plus courtes', () => {
    const gaps = planTargetedRevision({ reasons: LENGTH, measurement: short, html: SECTIONED_HTML, faqQuestions: FAQ_QUESTIONS })
    expect(short.measured).toBeLessThan(700)
    expect(gaps).toEqual({
      missingWords: Math.ceil((1000 - short.measured) / 50) * 50,
      // « Tarifs » (20 mots) puis « Zone couverte » (45) ; ni la FAQ ni « Appelez-nous », la dernière.
      thinSections: ['Tarifs', 'Zone couverte'],
      questions: [],
    })
  })

  it('la FAQ en dernier : la section d’appel qui la précède n’est pas à développer (recette du 09/12)', () => {
    const faqLast = SECTIONED_HTML.replace(/<h2>Appelez-nous<\/h2>\n<p>[^<]*<\/p>/, '')
      .replace('<h2>Questions fréquentes</h2>', `<h2>Appelez-nous</h2>\n<p>${filler(5, 'cta')}</p>\n<h2>Questions fréquentes</h2>`)
    const gaps = planTargetedRevision({ reasons: LENGTH, measurement: short, html: faqLast, faqQuestions: FAQ_QUESTIONS })
    expect(extractSections(faqLast).filter((section) => section.level === 2).map((section) => section.text)).toEqual([
      'Nos interventions', 'Tarifs', 'Zone couverte', 'Appelez-nous', 'Questions fréquentes',
    ])
    expect(gaps?.thinSections).toEqual(['Tarifs', 'Zone couverte'])
  })

  it('jamais les avis ni les témoignages : plus de mots là, ce seraient des avis inventés (recette du 09/12)', () => {
    const reviews = SECTIONED_HTML.replace('<h2>Tarifs</h2>', '<h2>Avis et retours de nos clients</h2>')
    const gaps = planTargetedRevision({ reasons: LENGTH, measurement: short, html: reviews, faqQuestions: FAQ_QUESTIONS })
    expect(gaps?.thinSections).toEqual(['Zone couverte', 'Nos interventions'])
  })

  it('une autre raison de refus à côté de la longueur : réécriture complète', () => {
    expect(
      planTargetedRevision({
        reasons: [...LENGTH, 'TITLE_TOO_SIMILAR: titre trop proche de /plombier-troyes'],
        measurement: short,
        html: SECTIONED_HTML,
        faqQuestions: FAQ_QUESTIONS,
      })
    ).toBeNull()
    expect(planTargetedRevision({ reasons: [], measurement: short, html: SECTIONED_HTML, faqQuestions: [] })).toBeNull()
  })

  it('jamais moins de 150 mots demandés', () => {
    const almost = measureLength({ html: SECTIONED_HTML, target: short.measured + 20 })
    const gaps = planTargetedRevision({ reasons: ['WORD_COUNT_TOO_LOW: x'], measurement: almost, html: SECTIONED_HTML, faqQuestions: [] })
    expect(gaps?.missingWords).toBe(150)
  })

  it('les questions sans section, quand la couverture fait refuser (L12d)', () => {
    const coverage = checkQuestionCoverage({
      questions: [
        { text: 'Combien coûte un plombier ?', engine: 'google' },
        { text: 'Intervenez-vous le dimanche ?', engine: 'google' },
        { text: 'Comment éviter le calcaire ?', engine: 'bing' },
      ],
      declared: [],
      outline: [],
      faq: SECTIONED_FAQ.map((item) => ({ question: item.q, answerWords: 45 })),
      excludedWords: [],
      mode: 'block',
    })
    const gaps = planTargetedRevision({
      reasons: ['QUESTION_COVERAGE_LOW: 1 question traitée sur 3'],
      measurement: measureLength({ html: SECTIONED_HTML, target: 0 }),
      coverage,
      html: SECTIONED_HTML,
      faqQuestions: FAQ_QUESTIONS,
    })
    expect(gaps).toEqual({
      missingWords: 0,
      thinSections: [],
      questions: ['Combien coûte un plombier ?', 'Comment éviter le calcaire ?'],
    })
  })
})

describe('insertSections — ajouter sans rien déplacer', () => {
  const section = (heading: string, level = 2): string => `<h${level}>${heading}</h${level}>\n<p>${filler(40, 'ajout')}</p>`
  const headings = (html: string): string[] => extractSections(html).map((entry) => `${entry.level}:${entry.text}`)

  it('après un H2 : à la fin de ce qu’il ouvre, sous-sections comprises', () => {
    const result = insertSections(SECTIONED_HTML, [{ after: 'Nos interventions', html: section('Débouchage') }], FAQ_QUESTIONS)
    expect(headings(result.html).slice(1, 6)).toEqual(['2:Nos interventions', '3:Fuites d’eau', '3:Chauffe-eau', '2:Débouchage', '2:Tarifs'])
    expect(result.inserted).toEqual([{ heading: 'Débouchage', level: 2, placement: 'after' }])
  })

  it('un H3 après un H2 devient sa dernière sous-section ; un H2 après un H3 va à la fin du H2 parent', () => {
    const h3 = insertSections(SECTIONED_HTML, [{ after: 'Tarifs', html: section('Le déplacement', 3) }], FAQ_QUESTIONS)
    expect(headings(h3.html).slice(4, 7)).toEqual(['2:Tarifs', '3:Le déplacement', '2:Zone couverte'])

    const h2 = insertSections(SECTIONED_HTML, [{ after: 'Fuites d’eau', html: section('Débouchage') }], FAQ_QUESTIONS)
    expect(headings(h2.html).slice(1, 6)).toEqual(['2:Nos interventions', '3:Fuites d’eau', '3:Chauffe-eau', '2:Débouchage', '2:Tarifs'])
  })

  it('titre introuvable, ou dans la FAQ : avant la FAQ ; sans FAQ, à la fin', () => {
    const unknown = insertSections(SECTIONED_HTML, [{ after: 'Nulle part', html: section('Débouchage') }], FAQ_QUESTIONS)
    expect(headings(unknown.html).slice(5, 8)).toEqual(['2:Zone couverte', '2:Débouchage', '2:Questions fréquentes'])
    expect(unknown.inserted[0].placement).toBe('before-faq')

    const inFaq = insertSections(SECTIONED_HTML, [{ after: 'Le devis est-il gratuit ?', html: section('Le calcaire', 3) }], FAQ_QUESTIONS)
    expect(headings(inFaq.html).slice(5, 8)).toEqual(['2:Zone couverte', '3:Le calcaire', '2:Questions fréquentes'])

    const noFaq = '<h1>T</h1><h2>A</h2><p>a</p><h2>B</h2><p>b</p>'
    const end = insertSections(noFaq, [{ after: 'Nulle part', html: section('C') }], [])
    expect(headings(end.html)).toEqual(['1:T', '2:A', '2:B', '2:C'])
    expect(end.inserted[0].placement).toBe('end')
  })

  it('le reste de la page ne change pas d’un caractère', () => {
    const added = section('Débouchage')
    const result = insertSections(SECTIONED_HTML, [{ after: 'Tarifs', html: added }], FAQ_QUESTIONS)
    expect(result.html.replace(`\n${added}\n`, '')).toBe(SECTIONED_HTML)
  })

  it('les liens sont retirés, leur texte gardé', () => {
    const result = insertSections(
      SECTIONED_HTML,
      [{ after: 'Tarifs', html: `<h3>Le déplacement</h3><p>Voir <a href="/tarifs">nos tarifs</a> ${filler(30, 'x')}</p>` }],
      FAQ_QUESTIONS
    )
    expect(result.html).toContain('<p>Voir nos tarifs x0')
    expect(result.html).not.toContain('href="/tarifs"')
  })

  it('refuse ce qui n’est pas une section, sans bloquer les autres', () => {
    const result = insertSections(
      SECTIONED_HTML,
      [
        { after: 'Tarifs', html: `<p>${filler(40, 'sans')}</p>` },
        { after: 'Tarifs', html: `<h1>Un autre H1</h1><p>${filler(40, 'h1')}</p>` },
        { after: 'Tarifs', html: section('Tarifs') },
        { after: 'Tarifs', html: '<h2>Trop court</h2><p>Deux mots.</p>' },
        { after: 'Tarifs', html: `<h3>Sous</h3><p>${filler(25, 'a')}</p><h2>Dessus</h2><p>${filler(25, 'b')}</p>` },
        { after: 'Tarifs', html: section('Le déplacement', 3), question: 'Combien coûte le déplacement ?' },
      ],
      FAQ_QUESTIONS
    )
    expect(result.refused.map((entry) => entry.reason)).toEqual([
      'ne commence pas par un titre H2 ou H3',
      'ne commence pas par un titre H2 ou H3',
      'titre déjà présent dans la page',
      'trop courte',
      'un H2 sous un H3',
    ])
    expect(result.inserted).toEqual([
      { heading: 'Le déplacement', level: 3, question: 'Combien coûte le déplacement ?', placement: 'after' },
    ])
  })
})
