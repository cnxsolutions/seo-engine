import { describe, expect, it } from 'vitest'
import { normalizeKeyword } from '@/src/core/domain/keywords/planner'
import type { Candidate, Family } from '@/src/core/domain/keywords/selection'
import { buildGroupingPrompt, readGrouping } from './grouping'

const family = (keyword: string, monthlyImpressions: number | null = null): Family => {
  const lead: Candidate = { keyword, normalized: normalizeKeyword(keyword), origin: 'seed', metrics: null, monthlyImpressions }
  return { lead, members: [lead] }
}
const families = ['couvreur', 'devis couvreur', 'démoussage', 'leroy merlin', 'emploi couvreur'].map((keyword) => family(keyword))
const names = (list: readonly Family[]) => list.map((item) => item.lead.keyword)

describe('buildGroupingPrompt', () => {
  const context = {
    businessName: 'Rénovation BT', businessType: 'Couvreur', places: ['Châlons-en-Champagne'],
    offer: { services: [{ name: 'Démoussage', description: '', audience: 'particuliers' }], exclusions: [] },
  }

  it('numbers the searches with their figure, and says the offer and the zone', () => {
    const { userPrompt } = buildGroupingPrompt(context, [family('couvreur', 150), family('zinguerie')])
    expect(userPrompt).toContain('1. couvreur (au moins 150)')
    expect(userPrompt).toContain('2. zinguerie (sans mesure)')
    expect(userPrompt).toContain('Démoussage — pour particuliers')
    expect(userPrompt).toContain('Châlons-en-Champagne')
  })

  it('tells a national campaign that a town is out of its zone', () => {
    expect(buildGroupingPrompt({ ...context, places: [] }, families).userPrompt).toContain('Nationale')
  })
})

describe('readGrouping', () => {
  it('reads groups, their parent and the discarded', () => {
    const { groups, discarded } = readGrouping(
      { groups: [{ k: [1, 2], intent: 'transactional', parent: null }, { k: [3], intent: 'local', parent: 2 }], discarded: { marque: [4], 'hors-offre': [5] } },
      families
    )
    expect(groups.map((group) => names(group.families))).toEqual([['couvreur', 'devis couvreur'], ['démoussage']])
    expect(groups[1].parent).toBe(groups[0])
    expect(discarded.map(({ family: { lead }, reason }) => [lead.keyword, reason])).toEqual([['emploi couvreur', 'hors-offre'], ['leroy merlin', 'marque']])
  })

  it('ignores a number it never gave, or gives twice, and says which it forgot', () => {
    const { groups, discarded } = readGrouping({ groups: [{ k: [1, 99, 0, 'x', '2'], intent: 'nope', parent: 1 }, { k: [1] }], discarded: { inconnu: [3], volume: [4] } }, families)
    expect(groups).toHaveLength(1)
    expect(names(groups[0].families)).toEqual(['couvreur', 'devis couvreur'])
    expect(groups[0]).toMatchObject({ intent: 'informational', parent: null })
    expect(discarded.map(({ reason }) => reason)).toEqual(['non-classe', 'non-classe', 'non-classe'])
  })

  it('refuses an answer without a single usable number', () => {
    for (const answer of [null, [], {}, { groups: [] }, { groups: [{ k: [42] }] }, { groups: [], discarded: { marque: [42] } }]) {
      expect(() => readGrouping(answer, families)).toThrow(/aucun numero/)
    }
  })

  it('accepts that every search is set aside', () => {
    expect(readGrouping({ groups: [], discarded: { 'hors-offre': [1, 2, 3, 4, 5] } }, families)).toMatchObject({ groups: [], discarded: { length: 5 } })
  })
})
