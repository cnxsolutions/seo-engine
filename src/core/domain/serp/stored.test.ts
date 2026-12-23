// SERP-7 — la fiche et la couverture relues depuis `page_payload` : jamais une
// exception, jamais une entrée que le domaine ne reconnaît pas transmise à l'écran.

import { describe, expect, it } from 'vitest'
import { parseStoredCoverage, parseStoredResearch } from './stored'

const RESEARCH = {
  query: 'plombier Troyes',
  readAt: '2026-12-10T08:47:00.000Z',
  google: {
    engine: 'google',
    fetchedAt: '2026-12-10T08:47:00.000Z',
    questions: ['Combien coûte un plombier ?'],
    relatedSearches: ['plombier pas cher'],
    topResults: [{ position: 1, title: 'Concurrent', url: 'https://concurrent.test' }],
  },
  bing: null,
  competitors: [{ url: 'https://concurrent.test', position: 1, words: 1200 }],
  medianWordCount: 1200,
  questions: [{ text: 'Combien coûte un plombier ?', engine: 'google' }],
  relatedSearches: ['plombier pas cher'],
  suggestions: ['plombier troyes urgence'],
  vocabulary: ['dépannage'],
  failures: [{ source: 'bing', cause: 'Quota de recherches épuisé.' }],
}

describe('parseStoredResearch', () => {
  it('rend la fiche telle qu’elle a été rangée', () => {
    expect(parseStoredResearch(RESEARCH)).toEqual(RESEARCH)
  })

  it('relit les sections communes d’une fiche qui les a', () => {
    const withSections = { ...RESEARCH, commonSections: ['Nos tarifs', 42, 'Délais'] }
    expect(parseStoredResearch(withSections)?.commonSections).toEqual(['Nos tarifs', 'Délais'])
  })

  it('relit les questions écartées, et laisse tomber un motif inconnu', () => {
    const setAside = [{ text: 'Quel logiciel pour une église ?', engine: 'google', reason: 'hors-sujet' }]
    expect(parseStoredResearch({ ...RESEARCH, setAside: [...setAside, { ...setAside[0], reason: 'autre' }, 42] })?.setAside).toEqual(setAside)
  })

  it('null quand l’essentiel manque : ni requête, ni date, ou pas un objet', () => {
    expect(parseStoredResearch(null)).toBeNull()
    expect(parseStoredResearch('fiche')).toBeNull()
    expect(parseStoredResearch([RESEARCH])).toBeNull()
    expect(parseStoredResearch({ ...RESEARCH, query: '  ' })).toBeNull()
    expect(parseStoredResearch({ ...RESEARCH, readAt: undefined })).toBeNull()
  })

  it('laisse tomber ce qu’il ne reconnaît pas, garde le reste', () => {
    const parsed = parseStoredResearch({
      ...RESEARCH,
      bing: 'lu',
      questions: [{ text: 'Question Yahoo ?', engine: 'yahoo' }, { text: '' , engine: 'bing' }, ...RESEARCH.questions, 42],
      competitors: [{ url: 'https://sans-mots.test', position: 2 }, ...RESEARCH.competitors],
      vocabulary: ['dépannage', 12, null, ' fuite '],
      failures: [{ source: 'serpapi', cause: 'inconnue' }, ...RESEARCH.failures],
      medianWordCount: -5,
    })
    expect(parsed?.bing).toBeNull()
    expect(parsed?.questions).toEqual(RESEARCH.questions)
    expect(parsed?.competitors).toEqual(RESEARCH.competitors)
    expect(parsed?.vocabulary).toEqual(['dépannage', 'fuite'])
    expect(parsed?.failures).toEqual(RESEARCH.failures)
    expect(parsed?.medianWordCount).toBeNull()
  })

  it('une fiche du L12a sans listes complètes se lit quand même', () => {
    const parsed = parseStoredResearch({ query: 'plombier Troyes', readAt: '2026-12-10T08:47:00.000Z' })
    expect(parsed).toMatchObject({ google: null, bing: null, questions: [], vocabulary: [], medianWordCount: null })
  })
})

const COVERAGE = {
  applies: true,
  mode: 'observe',
  total: 3,
  covered: 1,
  skipped: 1,
  missing: 1,
  meetsThreshold: false,
  questions: [
    { question: 'Combien coûte un plombier ?', engine: 'google', status: 'covered', heading: 'Nos tarifs', declared: true },
    { question: 'Faut-il couper l’eau ?', engine: 'bing', status: 'skipped', reason: 'Hors sujet pour un dépannage.' },
    { question: 'Intervenez-vous le dimanche ?', engine: 'google', status: 'missing', cause: 'section-too-short', heading: 'Le dimanche' },
  ],
}

describe('parseStoredCoverage', () => {
  it('rend le verdict tel qu’il a été rangé', () => {
    expect(parseStoredCoverage(COVERAGE)).toEqual(COVERAGE)
  })

  it('null sans liste de questions', () => {
    expect(parseStoredCoverage(null)).toBeNull()
    expect(parseStoredCoverage({ ...COVERAGE, questions: 'trois' })).toBeNull()
  })

  it('refait les comptes sur les questions relues, jamais sur les chiffres rangés', () => {
    const parsed = parseStoredCoverage({
      ...COVERAGE,
      total: 9,
      covered: 7,
      questions: [
        ...COVERAGE.questions,
        { question: 'Sans titre ?', engine: 'google', status: 'covered' },
        { question: 'Sans motif ?', engine: 'google', status: 'skipped', reason: ' ' },
        { question: 'Statut inconnu ?', engine: 'google', status: 'peut-être' },
      ],
    })
    expect(parsed).toMatchObject({ total: 3, covered: 1, skipped: 1, missing: 1 })
  })

  it('une cause inconnue devient « non annoncée », un mode inconnu « observation »', () => {
    const parsed = parseStoredCoverage({
      ...COVERAGE,
      mode: 'strict',
      questions: [{ question: 'Combien ?', engine: 'google', status: 'missing', cause: 'mystère' }],
    })
    expect(parsed?.mode).toBe('observe')
    expect(parsed?.questions[0]).toEqual({ question: 'Combien ?', engine: 'google', status: 'missing', cause: 'not-declared', heading: null })
  })
})
