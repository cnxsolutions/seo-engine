import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/gbp/profile-store', () => ({ linkProfile: vi.fn(), profileOfSite: vi.fn() }))
vi.mock('@/lib/gbp/profiles', () => ({ readProfile: vi.fn() }))
vi.mock('@/lib/gbp/post-store', () => ({ savePosting: vi.fn() }))

const { linkProfile, profileOfSite } = await import('@/lib/gbp/profile-store')
const { readProfile } = await import('@/lib/gbp/profiles')
const { savePosting } = await import('@/lib/gbp/post-store')
const { PATCH, POST, PUT } = await import('./route')

const SITE = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const params = (id = SITE) => ({ params: Promise.resolve({ id }) })
const link = (body: unknown, id = SITE) => PUT(new Request('http://localhost/x', { method: 'PUT', body: JSON.stringify(body) }), params(id))
const read = (id = SITE) => POST(new Request('http://localhost/x', { method: 'POST' }), params(id))

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('PUT: choosing the profile', () => {
  it('links it, or keeps none', async () => {
    vi.mocked(linkProfile).mockResolvedValue(null)
    expect((await link({ profileId: PROFILE })).status).toBe(200)
    expect((await link({ profileId: null })).status).toBe(200)
    expect(vi.mocked(linkProfile).mock.calls).toEqual([[SITE, PROFILE], [SITE, null]])
  })

  it.each([['unknown', 404, 'Relisez-la'], ['taken', 409, 'autre site']] as const)('%s: refuses in words', async (refusal, status, words) => {
    vi.mocked(linkProfile).mockResolvedValue(refusal)
    const res = await link({ profileId: PROFILE })
    expect(res.status).toBe(status)
    expect((await res.json()).error).toContain(words)
  })

  it('refuses anything else', async () => {
    expect((await link({ profileId: 'x' })).status).toBe(400)
    expect((await link({})).status).toBe(400)
    expect((await link({ profileId: null, posting: 'auto' })).status).toBe(400)
    expect((await link({ profileId: null }, 's1')).status).toBe(404)
    expect(linkProfile).not.toHaveBeenCalled()
  })
})

describe('POST: reading it now', () => {
  it('reads the profile of the site', async () => {
    const profile = { id: PROFILE, listing: '1234567890' }
    vi.mocked(profileOfSite).mockResolvedValue(profile as never)
    vi.mocked(readProfile).mockResolvedValue('ok')
    expect((await read()).status).toBe(200)
    expect(readProfile).toHaveBeenCalledWith(profile)
  })

  it('has nothing to read without one', async () => {
    vi.mocked(profileOfSite).mockResolvedValue(null)
    expect((await read()).status).toBe(404)
    expect((await read('s1')).status).toBe(404)
    expect(readProfile).not.toHaveBeenCalled()
  })

  it('says why Google did not show it, and keeps a breakdown to itself', async () => {
    vi.mocked(profileOfSite).mockResolvedValue({ id: PROFILE } as never)
    vi.mocked(readProfile).mockResolvedValue('no_access')
    const refused = await read()
    expect(refused.status).toBe(503)
    expect((await refused.json()).error).toContain('n’a pas accès')
    vi.mocked(readProfile).mockRejectedValue(new Error('gbp_measures'))
    const broken = await read()
    expect(broken.status).toBe(500)
    expect(await broken.text()).not.toContain('gbp_measures')
  })
})

describe('PATCH: the rhythm of its posts', () => {
  const set = (body: unknown, id = SITE) => PATCH(new Request('http://localhost/x', { method: 'PATCH', body: JSON.stringify(body) }), params(id))

  it('keeps who writes them, and how often', async () => {
    vi.mocked(profileOfSite).mockResolvedValue({ id: PROFILE } as never)
    expect((await set({ posting: 'review', everyDays: 7 })).status).toBe(200)
    expect(savePosting).toHaveBeenCalledWith(PROFILE, 'review', 7)
  })

  it('refuses a rhythm the base would refuse, and a site without a profile', async () => {
    for (const body of [{ posting: 'auto', everyDays: 2 }, { posting: 'auto', everyDays: 31 }, { posting: 'always', everyDays: 7 }, { posting: 'auto' }]) expect((await set(body)).status).toBe(400)
    vi.mocked(profileOfSite).mockResolvedValue(null)
    expect((await set({ posting: 'off', everyDays: 7 })).status).toBe(404)
    expect((await set({ posting: 'off', everyDays: 7 }, 's1')).status).toBe(404)
    expect(savePosting).not.toHaveBeenCalled()
  })
})
