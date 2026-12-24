// ─────────────────────────────────────────────────────────────────────────────
// results — what each published subject brought (M6)
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it, vi } from 'vitest'
import type { GscCoverage, GscRawRow } from '@/lib/google/performance'
import { TRACKING_PAGE_LIMIT } from '@/lib/google/tracking'
import type { SubjectPage } from './campaign-store'
import { readCampaignResults, type CampaignResultsDeps } from './results'

const NOW = new Date('2027-03-10T10:00:00Z')
const CAMPAIGN = { id: 'c1', site_id: 's1', site: { name: 'CNX Solutions', url: 'https://cnx-solutions.fr' } }
const PAGE: SubjectPage = {
  id: 'g1', subject_id: 'subject-1', title: 'Agence SEO à Troyes', focus_keyword: 'agence seo troyes',
  published_url: 'https://cnx-solutions.fr/agence-seo-troyes/', published_at: '2027-01-01T08:00:00Z', updated_at: '2027-01-01T08:00:00Z',
}
const row = (date: string, query: string, impressions: number, position: number): GscRawRow =>
  ({ date, query, impressions, position, clicks: 0, page_url: 'https://www.cnx-solutions.fr/agence-seo-troyes' })

function deps(rows: GscRawRow[], coverage: Partial<GscCoverage> = {}, page: Partial<SubjectPage> = {}) {
  return {
    pages: vi.fn(async () => [{ ...PAGE, ...page }]),
    searches: vi.fn(async () => new Map([['g1', rows]])),
    coverage: vi.fn(async () => ({ readable: true, rowCount: 1, firstDate: '2026-10-01', lastDate: '2027-03-07', ...coverage })),
  } satisfies CampaignResultsDeps
}

describe('readCampaignResults', () => {
  it('says « à renforcer » of a page between the 5th and the 20th place, its brand searches left out', async () => {
    const read = deps([row('2027-01-20', 'agence seo troyes', 10, 30), row('2027-02-10', 'agence seo troyes', 40, 9), row('2027-02-11', 'cnx solutions', 5, 1)])
    const { results: [result] } = await readCampaignResults(CAMPAIGN, NOW, read)

    expect(read.pages).toHaveBeenCalledWith('c1', TRACKING_PAGE_LIMIT)
    expect(result).toMatchObject({ subjectId: 'subject-1', daysLive: 68, interpretation: { label: 'À renforcer' } })
    expect(result.months.map(({ state, impressions, position }) => ({ state, impressions, position }))).toEqual([
      { state: 'done', impressions: 10, position: 30 },
      { state: 'done', impressions: 45, position: 9 },
      { state: 'running', impressions: 0, position: null },
    ])
  })

  it('questions the keyword after sixty days without an impression, not before', async () => {
    const labelOf = async (published_at: string) =>
      (await readCampaignResults(CAMPAIGN, NOW, deps([], {}, { published_at }))).results[0].interpretation.label
    expect(await labelOf('2027-01-07T08:00:00Z')).toBe('Mot-clé à revoir')
    expect(await labelOf('2027-01-08T08:00:00Z')).toBe('Pas encore affichée')
  })

  it('judges no page while Search Console holds nothing for the site', async () => {
    const { lastDataDate, results: [result] } = await readCampaignResults(CAMPAIGN, NOW, deps([], { lastDate: null }))
    expect(lastDataDate).toBeNull()
    expect(result.interpretation.label).toBe('Trop tôt')
    expect(result.months.every(({ state }) => state === 'upcoming')).toBe(true)
  })

  it('fails when the measures cannot be read, rather than calling every page unseen', async () => {
    await expect(readCampaignResults(CAMPAIGN, NOW, deps([], { readable: false }))).rejects.toThrow(/illisible/)
  })
})
