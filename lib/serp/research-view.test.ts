// SERP-7 — ce que l'écran reçoit de la fiche d'une page quand on l'ouvre.

import { describe, expect, it } from 'vitest'
import type { SearchResearch } from '@/src/core/domain/serp/research'
import { toResearchResponse, toResearchSheetView } from './research-view'

const READ_AT = '2026-12-10T08:47:00.000Z'

const RESEARCH: SearchResearch = {
  query: 'plombier Troyes',
  readAt: READ_AT,
  google: { engine: 'google', fetchedAt: '', questions: [], relatedSearches: [], topResults: [{ position: 1, title: 'Concurrent', url: 'https://concurrent.test' }] },
  bing: null,
  competitors: [
    { url: 'https://a.test', position: 1, words: 900 },
    { url: 'https://b.test', position: 2, words: 1500 },
  ],
  medianWordCount: 1200,
  questions: [{ text: 'Combien coûte un plombier ?', engine: 'google' }],
  relatedSearches: ['plombier pas cher'],
  suggestions: ['plombier troyes urgence'],
  vocabulary: ['dépannage'],
  failures: [
    { source: 'bing', cause: 'Quota de recherches épuisé.' },
    { source: 'concurrents', cause: 'Aucune page concurrente lisible (blocage, délai ou page vide).' },
  ],
}

describe('toResearchSheetView', () => {
  const view = toResearchSheetView(RESEARCH)

  it('chaque moteur dit s’il a été lu, ou pourquoi il ne l’a pas été', () => {
    expect(view.engines).toEqual([
      // Une lecture sans date propre prend celle de la fiche.
      { engine: 'google', fetchedAt: READ_AT, cause: null },
      { engine: 'bing', fetchedAt: null, cause: 'Quota de recherches épuisé.' },
    ])
    expect(view.otherFailures).toEqual(['Aucune page concurrente lisible (blocage, délai ou page vide).'])
  })

  it('ce que le rédacteur a reçu, sans la liste des adresses du top', () => {
    expect(view).toMatchObject({
      query: 'plombier Troyes',
      questions: RESEARCH.questions,
      relatedSearches: ['plombier pas cher'],
      suggestions: ['plombier troyes urgence'],
      vocabulary: ['dépannage'],
      medianWordCount: 1200,
      competitorCount: 2,
    })
    expect(JSON.stringify(view)).not.toContain('concurrent.test')
  })

  it('Google non lu le dit même sans cause ; Bing, qui n’est lu qu’à sa place, se tait', () => {
    expect(toResearchSheetView({ ...RESEARCH, google: null, failures: [] }).engines).toEqual([
      { engine: 'google', fetchedAt: null, cause: 'Lecture impossible.' },
    ])
  })

  it('les questions écartées avant la rédaction, vides sur une ancienne fiche', () => {
    expect(view.setAside).toEqual([])
    const setAside = [{ text: 'Quel salaire pour un plombier ?', engine: 'google' as const, reason: 'hors-offre' as const }]
    expect(toResearchSheetView({ ...RESEARCH, setAside }).setAside).toEqual(setAside)
  })
})

describe('toResearchResponse', () => {
  it('la fiche et la couverture, chacune null quand elle manque', () => {
    expect(toResearchResponse({ research: null, coverage: null })).toEqual({ sheet: null, coverage: null })
    expect(toResearchResponse({ research: RESEARCH, coverage: null }).sheet?.query).toBe('plombier Troyes')
  })

  it('une couverture sans question lisible n’est pas une couverture', () => {
    expect(toResearchResponse({ research: RESEARCH, coverage: { applies: false, questions: [{ status: 'covered' }] } }).coverage).toBeNull()
  })
})
