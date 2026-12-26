import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AiOutputError } from '@/lib/ai/openai'

vi.mock('@/lib/gbp/maps-store', () => ({ followKeywords: vi.fn(), mapsProfileOfSite: vi.fn(), saveArea: vi.fn(), storeProposals: vi.fn() }))
vi.mock('@/lib/gbp/keyword-proposals', async (original) => ({ ...(await original<typeof import('@/lib/gbp/keyword-proposals')>()), proposeKeywords: vi.fn() }))

const { followKeywords, mapsProfileOfSite, saveArea, storeProposals } = await import('@/lib/gbp/maps-store')
const { NothingToReadError, proposeKeywords } = await import('@/lib/gbp/keyword-proposals')
const { POST, PUT } = await import('./route')

const SITE = '11111111-1111-4111-8111-111111111111'
const KEYWORD = '22222222-2222-4222-8222-222222222222'
const PROFILE = { id: 'p1', search_area: null, address_line: '1 rue Test, 10000 Troyes, France' }
const params = (id = SITE) => ({ params: Promise.resolve({ id }) })
const propose = (id = SITE) => POST(new Request('http://localhost/x', { method: 'POST' }), params(id))
const choose = (body: unknown, id = SITE) => PUT(new Request('http://localhost/x', { method: 'PUT', body: JSON.stringify(body) }), params(id))
const choice = (overrides: object = {}) => ({ keywords: [KEYWORD], added: [], area: '10000 Troyes, France', ...overrides })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(mapsProfileOfSite).mockResolvedValue(PROFILE as never)
  vi.mocked(followKeywords).mockResolvedValue(null)
})

describe('POST: proposing', () => {
  it('stores what the site sells', async () => {
    const proposals = [{ keyword: 'plombier', service: 'Dépannage' }]
    vi.mocked(proposeKeywords).mockResolvedValue(proposals)
    const res = await propose()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ proposed: 1 })
    expect(proposeKeywords).toHaveBeenCalledWith({ ...PROFILE, site_id: SITE })
    expect(storeProposals).toHaveBeenCalledWith('p1', proposals)
  })

  it('keeps the earlier proposals when nothing usable came out', async () => {
    vi.mocked(proposeKeywords).mockResolvedValue([])
    expect((await propose()).status).toBe(422)
    expect(storeProposals).not.toHaveBeenCalled()
  })

  it.each([
    [() => new NothingToReadError(), 422, 'lancez sa lecture'],
    [() => new AiOutputError('empty', 'mots-cles', 'x'), 502, 'pas utilisable'],
    [() => new Error('clé refusée sk-ant'), 500, 'n’a pas abouti'],
  ])('says in words what went wrong (%#)', async (error, status, words) => {
    vi.mocked(proposeKeywords).mockRejectedValue(error())
    const res = await propose()
    expect(res.status).toBe(status)
    const text = await res.text()
    expect(text).toContain(words)
    expect(text).not.toContain('sk-ant')
  })

  it('needs a profile', async () => {
    vi.mocked(mapsProfileOfSite).mockResolvedValue(null)
    expect((await propose()).status).toBe(404)
    expect((await propose('s1')).status).toBe(404)
    expect(proposeKeywords).not.toHaveBeenCalled()
  })
})

describe('PUT: choosing', () => {
  it('keeps the ticked ones, those typed, and leaves the town alone when it did not change', async () => {
    expect((await choose(choice({ added: [' « chauffagiste » ', '-'] }))).status).toBe(200)
    expect(followKeywords).toHaveBeenCalledWith('p1', [KEYWORD], ['chauffagiste'])
    expect(saveArea).not.toHaveBeenCalled()
  })

  it('looks from another town when asked, never from nowhere', async () => {
    await choose(choice({ area: '51100 Reims' }))
    expect(saveArea).toHaveBeenCalledWith('p1', '51100 Reims')
    vi.mocked(saveArea).mockClear()
    await choose(choice({ area: ' ' }))
    expect(saveArea).not.toHaveBeenCalled()
  })

  it('stops at ten, before the base and by the base', async () => {
    const tooMany = await choose(choice({ keywords: Array.from({ length: 11 }, () => KEYWORD) }))
    expect(tooMany.status).toBe(422)
    expect(followKeywords).not.toHaveBeenCalled()
    vi.mocked(followKeywords).mockResolvedValue('too_many')
    const refused = await choose(choice())
    expect(refused.status).toBe(422)
    expect((await refused.json()).error).toContain('10 mots-clés au plus')
  })

  it('refuses anything else', async () => {
    for (const body of [null, {}, choice({ keywords: ['x'] }), choice({ added: ['x'.repeat(81)] }), choice({ area: 'x'.repeat(121) }), choice({ profile: 'p2' })]) expect((await choose(body)).status).toBe(400)
    expect(followKeywords).not.toHaveBeenCalled()
    expect((await choose(choice(), 's1')).status).toBe(404)
  })
})
