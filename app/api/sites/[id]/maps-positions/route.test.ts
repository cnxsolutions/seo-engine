import { beforeEach, describe, expect, it, vi } from 'vitest'

const after = vi.hoisted(() => vi.fn())
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after }))
vi.mock('@/lib/gbp/maps-store', () => ({ mapsProfileOfSite: vi.fn() }))
vi.mock('@/lib/gbp/positions', () => ({ startMeasure: vi.fn() }))

const { mapsProfileOfSite } = await import('@/lib/gbp/maps-store')
const { startMeasure } = await import('@/lib/gbp/positions')
const { POST } = await import('./route')

const SITE = '11111111-1111-4111-8111-111111111111'
const measure = (id = SITE) => POST(new Request('http://localhost/x', { method: 'POST' }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(mapsProfileOfSite).mockResolvedValue({ id: 'p1' } as never)
})

describe('POST: measuring now', () => {
  it('answers at once, and measures behind the answer', async () => {
    const run = vi.fn(async () => 'ok' as const)
    vi.mocked(startMeasure).mockResolvedValue({ run })
    expect((await measure()).status).toBe(202)
    expect(run).not.toHaveBeenCalled()
    expect(after).toHaveBeenCalledWith(run)
  })

  it.each([['off', 'production'], ['stopped', 'se reconnecter'], ['running', 'déjà en cours']] as const)('%s: says why it does not start', async (refusal, words) => {
    vi.mocked(startMeasure).mockResolvedValue({ refusal })
    const res = await measure()
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain(words)
    expect(after).not.toHaveBeenCalled()
  })

  it('needs a profile, and keeps a breakdown to itself', async () => {
    vi.mocked(mapsProfileOfSite).mockResolvedValue(null)
    expect((await measure()).status).toBe(404)
    expect((await measure('s1')).status).toBe(404)
    vi.mocked(mapsProfileOfSite).mockRejectedValue(new Error('gbp_profiles'))
    const broken = await measure()
    expect(broken.status).toBe(500)
    expect(await broken.text()).not.toContain('gbp_profiles')
  })
})
