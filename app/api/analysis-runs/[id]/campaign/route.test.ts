// ─────────────────────────────────────────────────────────────────────────────
// POST /api/analysis-runs/[id]/campaign — tests
// SEO Engine - The wizard creates a campaign, and plans nothing (M5).
// ─────────────────────────────────────────────────────────────────────────────

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/db', () => ({ getAnalysisRunById: vi.fn(), createCampaign: vi.fn() }))
vi.mock('@/lib/ai/provider', () => ({ DEFAULT_GENERATION_MODEL: 'gpt-test' }))

const { createCampaign, getAnalysisRunById } = await import('@/lib/db')
const { POST } = await import('./route')

const analysis = (gapAnalysis: { missingKeywords: string[]; source?: 'ai' | 'fallback' }) => ({
  id: 'run-1',
  site_id: 'site-1',
  status: 'completed',
  input: { siteUrl: 'https://exemple.fr', businessType: 'agence IA', competitorUrls: [] },
  analysis_data: { gapAnalysis },
})

const FORM = {
  site_id: 'site-1',
  business_type: 'agence IA et automatisation',
  business_name: 'Agence Dupont',
  keywords: ['agence IA', 'automatisation'],
  scope: 'local',
  communes: ['Troyes', 'Reims'],
  schedule_frequency: 'every_2_days',
  cycle_duration_days: 14,
}

function post(body: Record<string, unknown>) {
  return POST(
    new NextRequest('http://localhost/api/analysis-runs/run-1/campaign', { method: 'POST', body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: 'run-1' }) },
  )
}

const created = () => vi.mocked(createCampaign).mock.calls[0][0]

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getAnalysisRunById).mockResolvedValue(analysis({ missingKeywords: ['chatbot', 'agent IA'], source: 'ai' }) as never)
  vi.mocked(createCampaign).mockResolvedValue({ id: 'campaign-1' } as never)
})

describe('POST /api/analysis-runs/[id]/campaign', () => {
  it('cree la campagne du formulaire et ne rend qu elle : aucun plan', async () => {
    const res = await post(FORM)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ campaign: { id: 'campaign-1' } })
    expect(created()).toMatchObject({
      site_id: 'site-1',
      keywords: ['agence IA', 'automatisation'],
      communes: ['Troyes', 'Reims'],
      schedule_frequency: 'every_2_days',
      cycle_duration_days: 14,
      is_active: true,
    })
  })

  it('sans mot-cle saisi : ceux que l analyse a trouves, jamais ceux d une analyse sans modele', async () => {
    await post({ ...FORM, keywords: [] })
    expect(created().keywords).toEqual(['chatbot', 'agent IA'])

    vi.mocked(createCampaign).mockClear()
    vi.mocked(getAnalysisRunById).mockResolvedValue(analysis({ missingKeywords: ['bienvenue', 'accueil'], source: 'fallback' }) as never)
    await post({ ...FORM, keywords: [] })
    expect(created().keywords).toEqual([])
  })

  it('une campagne nationale n a ni commune ni departement', async () => {
    await post({ ...FORM, scope: 'national', department: 'Aube' })
    expect(created()).toMatchObject({ communes: [], department: '' })
  })

  it('une campagne locale sans commune est refusee', async () => {
    const res = await post({ ...FORM, communes: [], department: 'Marne' })
    expect(res.status).toBe(500)
    expect((await res.json()).error).toContain('commune')
    expect(createCampaign).not.toHaveBeenCalled()
  })

  it('une analyse inconnue : 404, rien n est cree', async () => {
    vi.mocked(getAnalysisRunById).mockResolvedValue(null)
    expect((await post(FORM)).status).toBe(404)
    expect(createCampaign).not.toHaveBeenCalled()
  })
})
