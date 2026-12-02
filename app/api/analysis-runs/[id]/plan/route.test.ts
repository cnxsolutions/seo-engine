// ─────────────────────────────────────────────────────────────────────────────
// POST /api/analysis-runs/[id]/plan — tests
// SEO Engine - One wizard, one campaign: « Générer le plan » twice reuses it.
// ─────────────────────────────────────────────────────────────────────────────

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/db', () => ({
  getAnalysisRunById: vi.fn(),
  getCampaignByIdSafe: vi.fn(),
  createCampaign: vi.fn(),
  updateCampaign: vi.fn(),
  getLatestCyclePlan: vi.fn(),
  createCyclePlan: vi.fn(),
  updateCyclePlan: vi.fn(),
}))
vi.mock('@/lib/planning/brief-plan', () => ({ generateBriefPlan: vi.fn() }))
vi.mock('@/lib/ai/provider', () => ({ DEFAULT_GENERATION_MODEL: 'gpt-test' }))

const db = await import('@/lib/db')
const { generateBriefPlan } = await import('@/lib/planning/brief-plan')
const { POST } = await import('./route')

const ANALYSIS = {
  id: 'run-1',
  site_id: 'site-1',
  status: 'completed',
  input: { siteUrl: 'https://cnx-solutions.fr', businessType: 'agence IA', competitorUrls: [] },
  analysis_data: { gapAnalysis: { missingKeywords: [] } },
}

const FORM = {
  site_id: 'site-1',
  business_type: 'agence IA et automatisation',
  business_name: 'CNX Solutions',
  keywords: ['agence IA', 'automatisation'],
  scope: 'local',
  communes: ['Troyes', 'Reims'],
  schedule_frequency: 'every_2_days',
  cycle_duration_days: 14,
  page_types: ['pillar', 'child', 'local_pack'],
}

const WIZARD_CAMPAIGN = { id: 'campaign-1', site_id: 'site-1', current_cycle_id: null }
const DRAFT = { id: 'plan-1', campaign_id: 'campaign-1', cycle_number: 1, status: 'draft' }

function post(body: Record<string, unknown>) {
  return POST(
    new NextRequest('http://localhost/api/analysis-runs/run-1/plan', { method: 'POST', body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: 'run-1' }) },
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(db.getAnalysisRunById).mockResolvedValue(ANALYSIS as never)
  vi.mocked(db.createCampaign).mockResolvedValue(WIZARD_CAMPAIGN as never)
  vi.mocked(db.getCampaignByIdSafe).mockResolvedValue(WIZARD_CAMPAIGN as never)
  vi.mocked(db.createCyclePlan).mockImplementation(async (payload) => ({ id: 'plan-new', ...payload }) as never)
  vi.mocked(generateBriefPlan).mockResolvedValue([{ estimated_word_count: 1200 }] as never)
})

describe('POST /api/analysis-runs/[id]/plan', () => {
  it('cree la campagne au premier plan', async () => {
    vi.mocked(db.getLatestCyclePlan).mockResolvedValue(null)

    const res = await post(FORM)

    expect(res.status).toBe(200)
    expect(db.createCampaign).toHaveBeenCalledTimes(1)
    expect(db.createCyclePlan).toHaveBeenCalledWith(expect.objectContaining({ cycle_number: 1, status: 'draft' }))
  })

  it('reutilise la campagne de l assistant au second clic, mise a jour avec le formulaire', async () => {
    vi.mocked(db.getLatestCyclePlan).mockResolvedValue(DRAFT as never)

    const res = await post({ ...FORM, campaign_id: 'campaign-1', communes: ['Troyes', 'Reims', 'Sens'] })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(db.createCampaign).not.toHaveBeenCalled()
    const [id, values] = vi.mocked(db.updateCampaign).mock.calls[0]
    expect(id).toBe('campaign-1')
    expect(values.communes).toEqual(['Troyes', 'Reims', 'Sens'])
    // Its life is not the form's: activation, cycle, renewal and site stay as they are.
    for (const field of ['site_id', 'is_active', 'current_cycle_id', 'cycle_auto_renew', 'last_crawl_at']) {
      expect(values).not.toHaveProperty(field)
    }
    // The draft is replaced in place: still cycle 1, same plan id for the page.
    expect(db.createCyclePlan).not.toHaveBeenCalled()
    expect(db.updateCyclePlan).toHaveBeenCalledWith('plan-1', expect.objectContaining({ status: 'draft', total_pages: 1 }))
    expect(body.plan.id).toBe('plan-1')
    expect(body.plan.cycle_number).toBe(1)
  })

  it('refuse de reecrire une campagne deja lancee', async () => {
    vi.mocked(db.getCampaignByIdSafe).mockResolvedValue({ ...WIZARD_CAMPAIGN, current_cycle_id: 'plan-0' } as never)
    vi.mocked(db.getLatestCyclePlan).mockResolvedValue({ ...DRAFT, status: 'executing' } as never)

    const res = await post({ ...FORM, campaign_id: 'campaign-1' })

    expect(res.status).toBe(409)
    expect(db.updateCampaign).not.toHaveBeenCalled()
    expect(generateBriefPlan).not.toHaveBeenCalled()
  })

  it('refuse une campagne d un autre site', async () => {
    vi.mocked(db.getCampaignByIdSafe).mockResolvedValue({ ...WIZARD_CAMPAIGN, site_id: 'site-2' } as never)

    const res = await post({ ...FORM, campaign_id: 'campaign-1' })

    expect(res.status).toBe(409)
    expect(db.updateCampaign).not.toHaveBeenCalled()
  })
})
