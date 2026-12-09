// SERP-7 — les mots de l'écran : « 5 questions sur 6 traitées », et chaque cause
// dite en français, jamais un code.

import { describe, expect, it } from 'vitest'
import type { CheckedQuestion, MissingCause } from '@/src/core/domain/serp/coverage'
import { coverageConsequence, coverageHeadline, coverageTone, coverageVerdict, questionOutcome } from './research-labels'

const figures = { total: 6, covered: 5, skipped: 1, applies: true, meetsThreshold: true }

describe('coverageHeadline', () => {
  it('accorde la phrase au nombre', () => {
    expect(coverageHeadline({ total: 6, covered: 5 })).toBe('5 questions sur 6 traitées')
    expect(coverageHeadline({ total: 3, covered: 1 })).toBe('1 question sur 3 traitée')
    expect(coverageHeadline({ total: 2, covered: 0 })).toBe('0 question sur 2 traitée')
  })
})

describe('coverageTone et coverageVerdict', () => {
  it('seuil atteint', () => {
    expect(coverageTone(figures)).toBe('success')
    expect(coverageVerdict(figures)).toBe('Seuil atteint : il fallait au moins 4 traitées et au plus 2 écartées\u00a0; 1 écartée ici.')
  })

  it('seuil manqué', () => {
    const below = { total: 3, covered: 1, skipped: 0, applies: true, meetsThreshold: false }
    expect(coverageTone(below)).toBe('warning')
    expect(coverageVerdict(below)).toBe('Seuil non atteint : il fallait au moins 2 traitées et au plus 1 écartée.')
  })

  it('moins de trois questions : le chiffre, sans jugement', () => {
    const few = { total: 2, covered: 1, skipped: 0, applies: false, meetsThreshold: true }
    expect(coverageTone(few)).toBe('muted')
    expect(coverageVerdict(few)).toMatch(/^Moins de 3 questions relevées/)
  })

  it('dit si la règle a retenu la page ou seulement observé', () => {
    expect(coverageConsequence('observe')).toMatch(/en observation/)
    expect(coverageConsequence('block')).toMatch(/retenue au contrôle/)
  })
})

describe('questionOutcome', () => {
  const asked = { question: 'Combien coûte un plombier ?', engine: 'google' } as const

  it('traitée : sous quel titre', () => {
    expect(questionOutcome({ ...asked, status: 'covered', heading: 'Nos tarifs', declared: true })).toEqual({
      label: 'Traitée',
      detail: 'sous « Nos tarifs »',
      tone: 'success',
    })
  })

  it('écartée : le motif du rédacteur', () => {
    expect(questionOutcome({ ...asked, status: 'skipped', reason: 'Hors sujet.' })).toMatchObject({ label: 'Écartée', detail: 'Hors sujet.' })
  })

  it('sans réponse : chaque cause du domaine a sa phrase, et le titre en cause quand il y en a un', () => {
    const causes: MissingCause[] = ['not-declared', 'heading-not-found', 'no-shared-word', 'section-too-short']
    const details = causes.map((cause) => questionOutcome({ ...asked, status: 'missing', cause, heading: null }).detail)
    expect(new Set(details).size).toBe(causes.length)
    for (const detail of details) expect(detail).not.toMatch(/undefined|-/)

    const short: CheckedQuestion = { ...asked, status: 'missing', cause: 'section-too-short', heading: 'Le prix' }
    expect(questionOutcome(short)).toEqual({
      label: 'Sans réponse',
      detail: '« Le prix » : la section qui suit son titre fait moins de 40 mots',
      tone: 'warning',
    })
  })
})
