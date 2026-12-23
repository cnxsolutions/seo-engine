import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ResearchQuestion } from '@/src/core/domain/serp/research'
import { buildQuestionPrompt, QUESTION_FILTER_TIMEOUT_MS, readSortedQuestions, sortQuestions, type QuestionContext } from './question-filter'

const asked = (...texts: string[]): ResearchQuestion[] => texts.map((text) => ({ text, engine: 'google' }))

const MADRASA: QuestionContext = {
  query: 'logiciel gestion madrasa',
  places: [],
  businessName: 'Madrasapp',
  businessType: 'logiciel de gestion',
  offer: {
    services: [{ name: 'Gestion des élèves', description: '', audience: 'écoles coraniques' }],
    exclusions: ['Comptabilité'],
  },
}
const QUESTIONS = asked(
  'Quel est le meilleur logiciel pour gérer une église ?',
  'Combien coûte un logiciel de gestion scolaire ?',
  'Quel logiciel pour les mairies ?'
)

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => undefined) })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('buildQuestionPrompt', () => {
  it('numérote les questions et donne la page, l’offre et ce qui n’en fait pas partie', () => {
    const { userPrompt } = buildQuestionPrompt(QUESTIONS, MADRASA)
    expect(userPrompt).toContain('« logiciel gestion madrasa »')
    expect(userPrompt).toContain('1. Quel est le meilleur logiciel pour gérer une église ?')
    expect(userPrompt).toContain('Gestion des élèves — pour écoles coraniques')
    expect(userPrompt).toContain('- Comptabilité')
  })

  it('sans fiche validée, juge sur la page seule', () => {
    const { userPrompt } = buildQuestionPrompt(QUESTIONS, { ...MADRASA, offer: null })
    expect(userPrompt).not.toContain("## Ce qu'elle")
    expect(userPrompt).toContain('3. Quel logiciel pour les mairies ?')
  })
})

describe('readSortedQuestions', () => {
  it('écarte les numéros rendus, avec leur motif, et garde l’ordre des autres', () => {
    const { kept, setAside } = readSortedQuestions({ 'hors-sujet': [3, '1'] }, QUESTIONS, MADRASA)
    expect(kept).toEqual([QUESTIONS[1]])
    expect(setAside).toEqual([{ ...QUESTIONS[0], reason: 'hors-sujet' }, { ...QUESTIONS[2], reason: 'hors-sujet' }])
  })

  it('garde tout ce que la réponse ne désigne pas clairement', () => {
    for (const answer of [null, [], 'texte', {}, { 'hors-sujet': 1 }, { 'hors-sujet': [0, 4, 1.5, null, 'x'], inconnu: [1] }]) {
      expect(readSortedQuestions(answer, QUESTIONS, MADRASA)).toEqual({ kept: QUESTIONS, setAside: [] })
    }
  })

  it('garde la question qui reprend la recherche elle-même, sans exiger la ville', () => {
    const questions = asked('Comment faire pour apparaître sur Google Maps ?', 'Comment voir ma maison sur Google Maps ?')
    const page = { query: 'apparaître sur google maps Châlons-en-Champagne', places: ['Châlons-en-Champagne', 'Marne'] }
    expect(readSortedQuestions({ 'hors-offre': [1], 'hors-sujet': [2] }, questions, page)).toEqual({
      kept: [questions[0]],
      setAside: [{ ...questions[1], reason: 'hors-sujet' }],
    })
  })

  it('un numéro rendu sous deux motifs garde le premier', () => {
    expect(readSortedQuestions({ marque: [1], 'hors-offre': [1] }, QUESTIONS, MADRASA).setAside).toEqual([{ ...QUESTIONS[0], reason: 'hors-offre' }])
  })
})

describe('sortQuestions', () => {
  it('le cas « logiciel d’église » : la question n’arrive plus au rédacteur', async () => {
    const ask = vi.fn().mockResolvedValue('```json\n{"hors-sujet":[1,3],"hors-offre":[],"marque":[]}\n```')
    const { kept, setAside } = await sortQuestions(QUESTIONS, MADRASA, ask)
    expect(kept.map((question) => question.text)).toEqual(['Combien coûte un logiciel de gestion scolaire ?'])
    expect(setAside).toHaveLength(2)
  })

  it('ne demande rien au modèle quand rien n’est posé', async () => {
    const ask = vi.fn()
    expect(await sortQuestions([], MADRASA, ask)).toEqual({ kept: [], setAside: [] })
    expect(ask).not.toHaveBeenCalled()
  })

  it('garde toutes les questions quand le modèle tombe, répond mal ou tarde trop', async () => {
    const all = { kept: QUESTIONS, setAside: [] }
    expect(await sortQuestions(QUESTIONS, MADRASA, async () => { throw new Error('429') })).toEqual(all)
    expect(await sortQuestions(QUESTIONS, MADRASA, async () => 'désolé')).toEqual(all)

    vi.useFakeTimers()
    const late = sortQuestions(QUESTIONS, MADRASA, () => new Promise(() => undefined))
    await vi.advanceTimersByTimeAsync(QUESTION_FILTER_TIMEOUT_MS)
    expect(await late).toEqual(all)
  })
})
