// Checking a WordPress site keeps what was really observed: the extension that carries the title, and the right to publish.

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ getSiteById: vi.fn(), updateSite: vi.fn() }))
vi.mock('@/lib/publishing/wordpress/describe', () => ({ diagnose: vi.fn() }))
vi.mock('@/src/adapters/extractors/wordpress/WordPressExtractor', () => ({
  WordPressApiError: class extends Error {},
  createWordPressExtractor: () => ({ extract: async () => ({ name: 'n', label: 'l', extractedAt: new Date(0), contentTypes: [{ key: 'page', label: 'Pages', fields: [] }] }) }),
}))

import { NextRequest } from 'next/server'
import { getSiteById, updateSite } from '@/lib/db'
import { diagnose } from '@/lib/publishing/wordpress/describe'
import { wordPressModel } from '@/lib/sites/model'
import { POST } from './route'

const SITE = { id: 's1', type: 'wordpress', url: 'https://exemple.test', wp_username: 'u', wp_app_password: 'p', created_at: '2026-01-01', updated_at: '2026-01-01' }
const check = () => POST(new NextRequest('http://localhost:3000/api/schema/extract/s1', { method: 'POST' }), { params: Promise.resolve({ siteId: 's1' }) })
const given = (site: unknown) => vi.mocked(getSiteById).mockResolvedValue(site as Awaited<ReturnType<typeof getSiteById>>)

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  given(SITE)
})

describe('POST /api/schema/extract/[siteId]', () => {
  it('keeps what the settings read back', async () => {
    vi.mocked(diagnose).mockResolvedValue({ ok: true, message: '', notes: [], dialect: 'yoast', canPublish: true })
    expect((await check()).status).toBe(200)
    const { cms_schema } = vi.mocked(updateSite).mock.calls[0][1] as { cms_schema: unknown }
    expect(wordPressModel(cms_schema, null, new Date())).toMatchObject({ label: 'Prêt', text: expect.stringContaining('Yoast SEO') })
  })

  it('gives the reason of the site, and keeps nothing, when it refuses the account', async () => {
    vi.mocked(diagnose).mockResolvedValue({ ok: false, message: 'Un rôle Éditeur est requis.', notes: [] })
    const response = await check()
    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({ error: 'Un rôle Éditeur est requis.' })
    expect(updateSite).not.toHaveBeenCalled()
  })

  // It used to be swallowed: the button said « done » and the screen did not change.
  it('fails when the answer cannot be kept', async () => {
    vi.mocked(diagnose).mockResolvedValue({ ok: true, message: '', notes: [], dialect: 'aucun', canPublish: false })
    vi.mocked(updateSite).mockRejectedValue(new Error('base injoignable'))
    expect((await check()).status).toBe(500)
  })

  it('asks nothing of a site that has no access, is not WordPress, or does not exist', async () => {
    for (const [site, status] of [[{ ...SITE, wp_app_password: null }, 400], [{ ...SITE, type: 'nextjs' }, 400], [null, 404]] as const) {
      given(site)
      expect((await check()).status).toBe(status)
    }
    expect(diagnose).not.toHaveBeenCalled()
  })
})
