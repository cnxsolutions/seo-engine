// ─────────────────────────────────────────────────────────────────────────────
// /api/campaigns/[id]/keywords/results — what the subjects brought (M6)
// ─────────────────────────────────────────────────────────────────────────────

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ getCampaignByIdSafe: vi.fn() }))
vi.mock('@/lib/keywords/results', () => ({ readCampaignResults: vi.fn() }))

const { getCampaignByIdSafe } = await import('@/lib/db')
const { readCampaignResults } = await import('@/lib/keywords/results')
const { GET } = await import('./route')

const ID = '11111111-1111-4111-8111-111111111111'
const get = (id = ID) => GET(new Request('http://localhost/x'), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(getCampaignByIdSafe).mockResolvedValue({ id: ID, site_id: 's1', site: { name: 'X', url: 'https://x.fr' } } as Awaited<ReturnType<typeof getCampaignByIdSafe>>)
})

describe('GET', () => {
  it('reads the results of the campaign, on its own site', async () => {
    vi.mocked(readCampaignResults).mockResolvedValue({ lastDataDate: '2027-01-01', results: [] })
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ lastDataDate: '2027-01-01', results: [] })
    expect(readCampaignResults).toHaveBeenCalledWith(expect.objectContaining({ id: ID, site_id: 's1' }), expect.any(Date))
  })

  it('answers 404 to an unknown campaign and to anything that is not an id', async () => {
    expect((await get('c1')).status).toBe(404)
    vi.mocked(getCampaignByIdSafe).mockResolvedValue(null)
    expect((await get()).status).toBe(404)
  })

  it('says it failed without a word of the database', async () => {
    vi.mocked(readCampaignResults).mockRejectedValue(new Error('relation "engine_page_searches" does not exist'))
    const res = await get()
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toMatch(/engine_page_searches/)
  })
})
