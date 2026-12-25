import { describe, expect, it } from 'vitest'
import type { StoredSubject, SubjectDecision } from '@/lib/keywords/campaign-store'
import { closestFirst, countAgain, groupSubjects, outranksThePlan, pickCampaign, withDecisions } from './choices'
import type { HomeCampaign } from './state'

const subject = (id: string, status: StoredSubject['status'], extra: Partial<StoredSubject> = {}): StoredSubject => ({
  id, main_keyword: id, intent: 'local', parent_id: null, volume_low: 10, volume_high: 100, volume_source: 'google_ads', competition: null,
  bid_high: null, score: 10, score_parts: { volume: 1, intentWeight: 1, bidFactor: 1, zoneFactor: 1, chances: 1, reasons: [] },
  status, covered_by: null, coverage_evidence: [], ...extra,
})
const decisions = (entries: Record<string, SubjectDecision>) => new Map(Object.entries(entries))
const ids = (subjects: readonly StoredSubject[]) => subjects.map(({ id }) => id)

describe('pickCampaign', () => {
  const campaign = (id: string, active: boolean, proposed: number) => ({ id, active, subjects: { proposed, validated: 0, planned: 0, published: 0 } }) as HomeCampaign

  it('shows the one asked for, then where a choice waits, then an active one, then the newest', () => {
    const [newest, writing, waiting] = [campaign('newest', false, 0), campaign('writing', true, 0), campaign('waiting', false, 3)]
    expect(pickCampaign([newest, writing, waiting], 'newest')).toBe(newest)
    expect(pickCampaign([newest, writing, waiting], 'inconnue')).toBe(waiting)
    expect(pickCampaign([waiting, campaign('both', true, 1)], undefined)?.id).toBe('both')
    expect(pickCampaign([newest, writing], undefined)).toBe(writing)
    expect(pickCampaign([newest], undefined)).toBe(newest)
    expect(pickCampaign([], undefined)).toBeUndefined()
  })
})

describe('withDecisions', () => {
  it('shows a choice at once, and never over what the engine did since', () => {
    const shown = withDecisions([subject('a', 'proposed'), subject('b', 'planned'), subject('c', 'proposed')], decisions({ a: 'validated', b: 'validated' }))
    expect(shown.map(({ status }) => status)).toEqual(['validated', 'planned', 'proposed'])
  })
})

describe('groupSubjects', () => {
  it('keeps a refusal of this visit where it was clicked, and files the older ones', () => {
    const decided = decisions({ b: 'discarded' })
    const subjects = withDecisions(
      [subject('a', 'proposed'), subject('b', 'proposed'), subject('c', 'discarded'), subject('d', 'covered'), subject('e', 'published'), subject('f', 'planned'), subject('g', 'validated')],
      decided
    )
    const { open, refused, covered, published } = groupSubjects(subjects, decided)
    expect([ids(open), ids(refused), ids(covered), ids(published)]).toEqual([['a', 'b', 'g'], ['c'], ['d'], ['e']])
  })
})

describe('countAgain', () => {
  it('counts a planned subject among the chosen ones, as the database does', () => {
    const campaign = { name: 'Toitures', subjects: { proposed: 9, validated: 9, planned: 9, published: 9 } } as HomeCampaign
    expect(countAgain(campaign, [subject('a', 'proposed'), subject('b', 'validated'), subject('c', 'planned'), subject('d', 'covered')])).toEqual({
      name: 'Toitures', subjects: { proposed: 1, validated: 2, planned: 1, published: 0 },
    })
  })
})

describe('outranksThePlan', () => {
  it('compares the best left out with the last one planned', () => {
    const planned = [subject('a', 'planned', { score: 50 }), subject('b', 'planned', { score: 30 })]
    expect(outranksThePlan([...planned, subject('c', 'validated', { score: 40 })])).toBe(true)
    expect(outranksThePlan([...planned, subject('c', 'validated', { score: 30 })])).toBe(false)
    expect(outranksThePlan(planned)).toBe(false)
    expect(outranksThePlan([subject('c', 'validated')])).toBe(false)
  })
})

describe('closestFirst', () => {
  it('starts with the searches that share the most words, accents aside, then the best ones', () => {
    const target = subject('pv assemblée générale association', 'proposed')
    const others = [subject('dons en ligne', 'proposed', { score: 90 }), subject('modele pv assemblee generale', 'proposed'), subject('dissolution association', 'proposed'), subject('reçu fiscal', 'proposed', { score: 95 })]
    expect(ids(closestFirst(target, [target, ...others]))).toEqual(['modele pv assemblee generale', 'dissolution association', 'reçu fiscal', 'dons en ligne'])
  })
})
