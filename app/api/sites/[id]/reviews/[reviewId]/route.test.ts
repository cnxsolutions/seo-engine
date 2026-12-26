import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/gbp/profile-store', () => ({ setReviewAside: vi.fn() }))

const { setReviewAside } = await import('@/lib/gbp/profile-store')
const { PATCH } = await import('./route')

const SITE = '11111111-1111-4111-8111-111111111111'
const REVIEW = '22222222-2222-4222-8222-222222222222'
const change = (body: unknown, reviewId = REVIEW, id = SITE) =>
  PATCH(new Request('http://localhost/x', { method: 'PATCH', body: JSON.stringify(body) }), { params: Promise.resolve({ id, reviewId }) })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('PATCH: « Ne pas répondre »', () => {
  it('sets the review aside, and puts it back', async () => {
    vi.mocked(setReviewAside).mockResolvedValue(true)
    expect((await change({ aside: true })).status).toBe(200)
    expect((await change({ aside: false })).status).toBe(200)
    expect(vi.mocked(setReviewAside).mock.calls).toEqual([[SITE, REVIEW, expect.any(Date)], [SITE, REVIEW, null]])
  })

  it('knows no review of another site', async () => {
    vi.mocked(setReviewAside).mockResolvedValue(false)
    const res = await change({ aside: true })
    expect(res.status).toBe(404)
    expect((await res.json()).error).toBe('Avis introuvable.')
  })

  it('refuses anything else', async () => {
    expect((await change({ aside: 'oui' })).status).toBe(400)
    expect((await change({ aside: true, replied: true })).status).toBe(400)
    expect((await change({ aside: true }, 'x')).status).toBe(404)
    expect((await change({ aside: true }, REVIEW, 'x')).status).toBe(404)
    expect(setReviewAside).not.toHaveBeenCalled()
  })

  it('says so when it could not be kept, without the detail', async () => {
    vi.mocked(setReviewAside).mockRejectedValue(new Error('avis non mis de côté (secret)'))
    const res = await change({ aside: true })
    expect(res.status).toBe(500)
    expect((await res.json()).error).not.toContain('secret')
  })
})
