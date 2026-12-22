// ─────────────────────────────────────────────────────────────────────────────
// GET / PUT /api/campaigns/[id]/offer — la fiche offre (M1)
// ─────────────────────────────────────────────────────────────────────────────

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

vi.mock('@/lib/db', () => ({ getCampaignByIdSafe: vi.fn() }))
vi.mock('@/lib/offer/repository', () => ({ getOfferProfile: vi.fn(), saveOfferProfile: vi.fn() }))

const { getCampaignByIdSafe } = await import('@/lib/db')
const { getOfferProfile, saveOfferProfile } = await import('@/lib/offer/repository')
const { GET, PUT } = await import('./route')

const context = { params: Promise.resolve({ id: 'c1' }) }
const SAVED = { fields: {}, validatedAt: null, updatedAt: '2026-12-23T10:00:00Z' }

function put(body: unknown): NextRequest {
  return new Request('http://localhost/api/campaigns/c1/offer', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }) as unknown as NextRequest
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(getCampaignByIdSafe).mockResolvedValue({ id: 'c1' } as Awaited<ReturnType<typeof getCampaignByIdSafe>>)
  vi.mocked(saveOfferProfile).mockResolvedValue(SAVED as Awaited<ReturnType<typeof saveOfferProfile>>)
})

describe('GET /api/campaigns/[id]/offer', () => {
  it('rend la fiche, ou null quand la campagne n en a pas', async () => {
    vi.mocked(getOfferProfile).mockResolvedValue(null)
    const res = await GET({} as NextRequest, context)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ offer: null })
  })

  it('refuse une campagne inconnue', async () => {
    vi.mocked(getCampaignByIdSafe).mockResolvedValue(null)
    const res = await GET({} as NextRequest, context)
    expect(res.status).toBe(404)
    expect(getOfferProfile).not.toHaveBeenCalled()
  })

  it('dit l echec sans rien exposer de la base', async () => {
    vi.mocked(getOfferProfile).mockRejectedValue(new Error('[fiche offre] lecture : relation "offer_profiles" does not exist'))
    const res = await GET({} as NextRequest, context)
    const body = (await res.json()) as { error: string }
    expect(res.status).toBe(500)
    expect(body.error).not.toMatch(/offer_profiles|relation/)
  })
})

describe('PUT /api/campaigns/[id]/offer', () => {
  it('enregistre un brouillon incomplet, nettoye, non valide', async () => {
    const res = await PUT(put({ fields: { services: [], guarantees: '- Devis gratuit\n\n' }, validate: false }), context)
    expect(res.status).toBe(200)
    const [campaignId, fields, validated] = vi.mocked(saveOfferProfile).mock.calls[0]
    expect(campaignId).toBe('c1')
    expect(fields.guarantees).toEqual(['Devis gratuit'])
    expect(validated).toBe(false)
  })

  it('refuse de valider une fiche sans service, sans rien ecrire', async () => {
    const res = await PUT(put({ fields: { services: [{ name: '  ' }] }, validate: true }), context)
    const body = (await res.json()) as { error: string }
    expect(res.status).toBe(400)
    expect(body.error).toMatch(/au moins un service/)
    expect(saveOfferProfile).not.toHaveBeenCalled()
  })

  it('valide une fiche qui dit ce que l entreprise vend', async () => {
    const res = await PUT(put({ fields: { services: [{ name: 'Audit SEO' }] }, validate: true }), context)
    expect(res.status).toBe(200)
    expect(vi.mocked(saveOfferProfile).mock.calls[0][2]).toBe(true)
  })

  it('exige de savoir s il faut valider', async () => {
    const res = await PUT(put({ fields: {} }), context)
    expect(res.status).toBe(400)
    expect(saveOfferProfile).not.toHaveBeenCalled()
  })

  it('refuse un corps illisible et une campagne inconnue', async () => {
    expect((await PUT(put('pas du json'), context)).status).toBe(400)
    expect((await PUT(put([1, 2]), context)).status).toBe(400)
    vi.mocked(getCampaignByIdSafe).mockResolvedValue(null)
    expect((await PUT(put({ fields: {}, validate: false }), context)).status).toBe(404)
    expect(saveOfferProfile).not.toHaveBeenCalled()
  })
})
