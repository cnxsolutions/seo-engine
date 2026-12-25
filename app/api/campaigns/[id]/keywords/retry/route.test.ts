import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/keywords/campaign-store', () => ({ retryFailedSearches: vi.fn() }))

const { retryFailedSearches } = await import('@/lib/keywords/campaign-store')
const { POST } = await import('./route')

const ID = '11111111-1111-4111-8111-111111111111'
const post = (id = ID) => POST(new Request('http://localhost/x', { method: 'POST' }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('POST /api/campaigns/[id]/keywords/retry', () => {
  it('puts the searches without an answer back in the queue', async () => {
    vi.mocked(retryFailedSearches).mockResolvedValue(1)
    const res = await post()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ retried: 1 })
    expect(retryFailedSearches).toHaveBeenCalledWith(ID)
  })

  it('says there is nothing left to ask when another click did it', async () => {
    vi.mocked(retryFailedSearches).mockResolvedValue(0)
    expect((await post()).status).toBe(409)
  })

  it('refuses what is not an id, and keeps the database out of its answer', async () => {
    expect((await post('c1')).status).toBe(404)
    expect(retryFailedSearches).not.toHaveBeenCalled()
    vi.mocked(retryFailedSearches).mockRejectedValue(new Error('relation "keyword_research_runs" does not exist'))
    const res = await post()
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('keyword_research_runs')
  })
})
