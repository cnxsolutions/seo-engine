import { describe, expect, it, vi } from 'vitest'
import { normalizeKeyword } from '@/src/core/domain/keywords/planner'
import type { Candidate, Family } from '@/src/core/domain/keywords/selection'
import { buildGroupingPrompt, buildJudgingPrompt, JUDGED_PER_CALL, readGrouping, readJudging, sortByIntent, type Prompt } from './grouping'

const family = (keyword: string, monthlyImpressions: number | null = null): Family => {
  const lead: Candidate = { keyword, normalized: normalizeKeyword(keyword), origin: 'seed', metrics: null, monthlyImpressions }
  return { lead, members: [lead] }
}
const families = ['couvreur', 'devis couvreur', 'démoussage', 'leroy merlin', 'emploi couvreur'].map((keyword) => family(keyword))
const names = (list: readonly Family[]) => list.map((item) => item.lead.keyword)

const context = {
  businessName: 'Rénovation BT', businessType: 'Couvreur', places: ['Châlons-en-Champagne'],
  offer: { services: [{ name: 'Démoussage', description: '', audience: 'particuliers' }], exclusions: ['Pas de charpente neuve'] },
}

describe('the two prompts', () => {
  it('list the searches with their figure, and say what the business sells and to whom', () => {
    for (const build of [buildJudgingPrompt, buildGroupingPrompt]) {
      const { userPrompt } = build(context, [family('couvreur', 150), family('zinguerie')])
      expect(userPrompt).toContain('- couvreur (au moins 150)')
      expect(userPrompt).toContain('- zinguerie (sans mesure)')
      expect(userPrompt).toContain('Démoussage — pour particuliers')
    }
  })

  it('judge with the zone and the exclusions; a town is out of a national zone', () => {
    expect(buildJudgingPrompt(context, families).userPrompt).toMatch(/Pas de charpente neuve[\s\S]*Locale : Châlons-en-Champagne/)
    expect(buildJudgingPrompt({ ...context, places: [] }, families).userPrompt).toContain('Nationale')
  })
})

describe('readJudging', () => {
  it('reads a verdict for each search, however it is typed back', () => {
    const { kept, discarded } = readJudging(
      { verdicts: [['Couvreur', 'garde'], ['devis couvreur', 'garde'], ['demoussage', 'garde'], ['leroy merlin', 'marque'], ['emploi couvreur', 'hors-offre']] },
      families
    )
    expect(names(kept)).toEqual(['couvreur', 'devis couvreur', 'démoussage'])
    expect(discarded.map(({ family: { lead }, reason }) => [lead.keyword, reason])).toEqual([['leroy merlin', 'marque'], ['emploi couvreur', 'hors-offre']])
  })

  it('ignores a search it was not given, a second verdict, an unknown one, and says which it forgot', () => {
    const { kept, discarded } = readJudging(
      { verdicts: [['couvreur', 'garde'], ['couvreur', 'marque'], ['tuile', 'garde'], ['démoussage', 'peut-être'], ['leroy merlin', 'volume'], 'devis couvreur', [2, 'garde']] },
      families
    )
    expect(names(kept)).toEqual(['couvreur'])
    expect(discarded.map(({ reason }) => reason)).toEqual(['non-classe', 'non-classe', 'non-classe', 'non-classe'])
  })

  it('refuses an answer without a single usable verdict', () => {
    for (const answer of [null, [], {}, { verdicts: [] }, { verdicts: [[1, 'garde'], ['tuile', 'garde']] }]) {
      expect(() => readJudging(answer, families)).toThrow(/aucune recherche/)
    }
  })
})

describe('readGrouping', () => {
  it('reads groups and their parent', () => {
    const { groups, discarded } = readGrouping(
      { groups: [{ k: ['couvreur', 'devis couvreur'], intent: 'transactional', parent: null }, { k: ['démoussage'], intent: 'local', parent: 'devis couvreur' }] },
      families.slice(0, 3)
    )
    expect(groups.map((group) => names(group.families))).toEqual([['couvreur', 'devis couvreur'], ['démoussage']])
    expect(groups[1].parent).toBe(groups[0])
    expect(discarded).toEqual([])
  })

  it('ignores a search it was not given, or one placed twice, and says which it forgot', () => {
    const { groups, discarded } = readGrouping({ groups: [{ k: ['couvreur', 'tuile', 3, 'devis couvreur'], intent: 'nope', parent: 'couvreur' }, { k: ['couvreur'] }] }, families)
    expect(groups).toHaveLength(1)
    expect(names(groups[0].families)).toEqual(['couvreur', 'devis couvreur'])
    expect(groups[0]).toMatchObject({ intent: 'informational', parent: null })
    expect(discarded.map(({ reason }) => reason)).toEqual(['non-classe', 'non-classe', 'non-classe'])
  })

  it('refuses an answer without a single usable search', () => {
    for (const answer of [null, {}, { groups: [] }, { groups: [{ k: ['tuile'] }] }]) {
      expect(() => readGrouping(answer, families)).toThrow(/aucune recherche/)
    }
  })
})

describe('sortByIntent', () => {
  const searchesOf = ({ userPrompt }: Prompt) => [...userPrompt.matchAll(/^- (.+) \(sans mesure\)$/gm)].map(([, search]) => search)
  const isJudging = ({ userPrompt }: Prompt) => userPrompt.includes('"verdicts"')

  it('judges a batch at a time, then groups only what was kept', async () => {
    const many = Array.from({ length: JUDGED_PER_CALL + 5 }, (_, index) => family(index % 2 ? `prêt ${index}` : `couvreur ${index}`))
    const ask = vi.fn(async (prompt: Prompt) =>
      isJudging(prompt)
        ? { verdicts: searchesOf(prompt).map((search) => [search, search.startsWith('prêt') ? 'hors-offre' : 'garde']) }
        : { groups: [{ k: searchesOf(prompt), intent: 'transactional', parent: null }] }
    )
    const { groups, discarded } = await sortByIntent(context, many, ask)

    expect(ask.mock.calls.map(([prompt]) => searchesOf(prompt).length)).toEqual([JUDGED_PER_CALL, 5, 33])
    expect(groups).toHaveLength(1)
    expect(names(groups[0].families).every((keyword) => keyword.startsWith('couvreur'))).toBe(true)
    expect(discarded).toHaveLength(32)
  })

  it('has nothing to group when every search is set aside', async () => {
    const ask = vi.fn(async (prompt: Prompt) => ({ verdicts: searchesOf(prompt).map((search) => [search, 'hors-offre']) }))
    expect(await sortByIntent(context, families, ask)).toMatchObject({ groups: [], discarded: { length: 5 } })
    expect(ask).toHaveBeenCalledOnce()
  })
})
