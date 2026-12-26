import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HomeFacts } from '@/lib/home/state'

vi.mock('@/lib/home/read', () => ({ readHome: vi.fn() }))

const { readHome } = await import('@/lib/home/read')
const { GET } = await import('./route')

const FACTS: HomeFacts = { sites: [{ id: 's1', name: 'Lambert', access: true, described: true, google: 'ok', read: true }], disabled: [], campaigns: [], reviews: [{ siteId: 's1', siteName: 'Lambert', pages: 3 }], profiles: [], requests: 1, googleStopped: false, outage: null }

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('GET /api/accueil/compteur', () => {
  it('counts the lines of the home page', async () => {
    vi.mocked(readHome).mockResolvedValue(FACTS)
    expect(await (await GET()).json()).toEqual({ todo: 2 })
  })

  it('answers an error, never a zero, when the base cannot be read', async () => {
    vi.mocked(readHome).mockRejectedValue(new Error('relation "campaigns" does not exist'))
    const response = await GET()
    expect(response.status).toBe(500)
    expect(await response.text()).not.toMatch(/todo|relation/)
  })
})
