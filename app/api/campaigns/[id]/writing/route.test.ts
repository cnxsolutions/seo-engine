import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/scheduler/campaign-writing', () => ({ launchWriting: vi.fn(), pauseCampaign: vi.fn(), resumeCampaign: vi.fn() }))

const { launchWriting, pauseCampaign, resumeCampaign } = await import('@/lib/scheduler/campaign-writing')
const { PATCH, POST } = await import('./route')

const ID = '11111111-1111-4111-8111-111111111111'
const params = (id = ID) => ({ params: Promise.resolve({ id }) })
const launch = (id = ID) => POST(new Request('http://localhost/x', { method: 'POST' }), params(id))
const setActive = (body: unknown) => PATCH(new Request('http://localhost/x', { method: 'PATCH', body: JSON.stringify(body) }), params())

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST: launching the writing', () => {
  it('says how many pages are planned', async () => {
    vi.mocked(launchWriting).mockResolvedValue({ kind: 'launched', pages: 2 })
    const res = await launch()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ pages: 2 })
  })

  it.each([
    ['no_subject', 422, 'rien n’est choisi'],
    ['no_day', 422, 'aucun jour d’écriture'],
    ['busy', 409, 'déjà en cours'],
    ['not_found', 404, 'introuvable'],
  ] as const)('%s: refuses in words that say what to do', async (kind, status, words) => {
    vi.mocked(launchWriting).mockResolvedValue({ kind })
    const res = await launch()
    expect(res.status).toBe(status)
    expect((await res.json()).error).toContain(words)
  })

  it('refuses what is not an id, and keeps the breakdown out of its answer', async () => {
    expect((await launch('c1')).status).toBe(404)
    expect(launchWriting).not.toHaveBeenCalled()
    vi.mocked(launchWriting).mockRejectedValue(new Error('relation "cycle_plans" does not exist'))
    const res = await launch()
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('cycle_plans')
  })
})

describe('PATCH: pausing and resuming', () => {
  it('pauses', async () => {
    vi.mocked(pauseCampaign).mockResolvedValue(true)
    expect(await (await setActive({ active: false })).json()).toEqual({ active: false, pages: 0 })
    expect(resumeCampaign).not.toHaveBeenCalled()
    vi.mocked(pauseCampaign).mockResolvedValue(false)
    expect((await setActive({ active: false })).status).toBe(404)
  })

  it('resumes, and says what was planned on the way', async () => {
    vi.mocked(resumeCampaign).mockResolvedValue({ kind: 'resumed', pages: 3 })
    expect(await (await setActive({ active: true })).json()).toEqual({ active: true, pages: 3 })
    vi.mocked(resumeCampaign).mockResolvedValue({ kind: 'busy' })
    expect((await setActive({ active: true })).status).toBe(409)
  })

  it('refuses anything else', async () => {
    expect((await setActive({ active: 'oui' })).status).toBe(400)
    expect((await setActive({ active: true, is_active: false })).status).toBe(400)
    expect(resumeCampaign).not.toHaveBeenCalled()
  })
})
