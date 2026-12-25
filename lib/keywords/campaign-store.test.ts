import { describe, expect, it } from 'vitest'
import { lackingSearches, type ResearchRun } from './campaign-store'

const run = (id: string, status: ResearchRun['status'], finished: string | null = null): ResearchRun =>
  ({ id, status, outcome: null, detail: null, seeds: [`mot ${id}`], keywords: status === 'done' ? [`mot ${id}`, `idée ${id}`] : [], finished_at: finished })
const BUILT_AT = '2026-12-25T18:30:00Z'
const searching = { status: 'searching' as const, run_ids: ['a', 'b'], built_at: null }
const built = { ...searching, status: 'built' as const, built_at: BUILT_AT }
const answered = run('a', 'done', '2026-12-25T14:32:00Z')

describe('lackingSearches', () => {
  it('names the searches given up, while the others are awaited and after', () => {
    const expected = { state: 'unanswered', seeds: ['mot b'], run_ids: ['b'] }
    expect(lackingSearches(searching, [answered, run('b', 'failed'), run('other', 'failed')])).toEqual(expected)
    expect(lackingSearches(built, [answered, run('b', 'failed')])).toEqual(expected)
  })

  it('names the answer that came after the list was made', () => {
    expect(lackingSearches(built, [answered, run('b', 'done', '2026-12-25T20:22:00Z')])).toEqual({ state: 'late', seeds: ['mot b'], run_ids: ['b'] })
  })

  it('asks for nothing while the search is asked again, or when none is missing', () => {
    expect(lackingSearches(built, [answered, run('b', 'pending')])).toBeNull()
    expect(lackingSearches(built, [answered, run('b', 'done', '2026-12-25T18:27:00Z')])).toBeNull()
    expect(lackingSearches(searching, [answered, run('b', 'pending')])).toBeNull()
    expect(lackingSearches({ ...built, status: 'failed' }, [run('a', 'failed')])).toBeNull()
    expect(lackingSearches(null, [])).toBeNull()
  })
})
