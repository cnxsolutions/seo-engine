import { describe, expect, it, vi } from 'vitest'
import { getPerformanceMetrics, selectZeroClickPages } from './metrics'

const asked: string[] = []
let rows: Array<{ date: string }> = []
let failing = false

/** Answers every read with the same rows, and keeps the day each one starts from. */
function table() {
  const query = {
    select: () => query,
    in: () => query,
    order: () => query,
    limit: () => query,
    range: (from: number) => Promise.resolve({ data: from === 0 ? rows : [], error: null }),
    gte: (_column: string, day: string) => { asked.push(day); return query },
    then: (done: (answer: { data: typeof rows | null; error: { message: string } | null }) => void) =>
      done(failing ? { data: null, error: { message: 'base injoignable' } } : { data: rows.slice(-1), error: null }),
  }
  return query
}

vi.mock('@/lib/supabase', () => ({ createServiceClient: () => ({ from: table }) }))

const SITE = { id: 's1', name: 'Exemple', url: 'https://exemple.fr', type: 'wordpress', isActive: true, googleConnected: true, gscProperty: 'https://exemple.fr/' }

describe('the searches of a site', () => {
  const measured = (date: string) => ({ date, page_url: 'https://exemple.fr/', query: 'exemple', clicks: 1, impressions: 10, position: 2 })

  it('cover the last days Google reports on, not the last days of the calendar', async () => {
    rows = [measured('2026-11-25'), measured('2026-12-22')]
    const metrics = await getPerformanceMetrics('s1', 28, [SITE])
    expect(asked).toEqual(['2026-11-25'])
    expect(metrics).toMatchObject({ availability: 'ok', totals: { impressions: 20, clicks: 2 }, coverage: { firstDate: '2026-11-25', lastDate: '2026-12-22' } })
  })

  it('never turn a failed read, or a site not measured yet, into zeros', async () => {
    rows = []
    expect((await getPerformanceMetrics('s1', 28, [SITE])).availability).toBe('connected-no-data')
    failing = true
    expect((await getPerformanceMetrics('s1', 28, [SITE])).availability).toBe('unreadable')
  })
})

const stat = (pageUrl: string, query: string, impressions: number, clicks = 0, position = 12) => ({ pageUrl, query, impressions, clicks, position, ctr: 0 })

describe('the pages shown and never clicked', () => {
  it('keep an address that opens, the most shown of its spellings', () => {
    const [page] = selectZeroClickPages([
      stat('http://exemple.fr/devis/', 'devis', 4, 0, 30),
      stat('https://www.exemple.fr/devis', 'devis toiture', 16, 0, 10),
    ])
    expect(page).toEqual({ pageUrl: 'https://www.exemple.fr/devis', topQuery: 'devis toiture', impressions: 20, position: 14 })
  })

  it('leave out what was clicked once, and what was hardly shown', () => {
    expect(selectZeroClickPages([
      stat('https://exemple.fr/a', 'a', 50), stat('https://exemple.fr/a/', 'b', 5, 1), stat('https://exemple.fr/c', 'c', 9),
    ])).toEqual([])
  })
})
