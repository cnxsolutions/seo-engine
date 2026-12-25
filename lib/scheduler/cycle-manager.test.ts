// ─────────────────────────────────────────────────────────────────────────────
// A cycle that ends, and the one that follows it (M5, PLAN-4) — tests
// SEO Engine - Nothing starts without a subject, nothing is closed for nothing.
// ─────────────────────────────────────────────────────────────────────────────

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CyclePlan } from '@/lib/types'

vi.mock('@/lib/analyzer/crawler', () => ({ crawlWebsite: vi.fn() }))
vi.mock('@/lib/db', () => ({
  createCyclePlan: vi.fn(),
  getCampaignsWithExpiringCycles: vi.fn(),
  updateCampaign: vi.fn(),
  updateCyclePlan: vi.fn(),
  upsertSitePages: vi.fn(),
}))
vi.mock('@/src/adapters/rag/VectorIndexingService', () => ({ indexSitePages: vi.fn() }))
vi.mock('@/lib/keyword-requests/progress', () => ({ applyStartedPlan: vi.fn(), releaseReplacedSlots: vi.fn() }))
vi.mock('@/lib/planning/brief-plan', () => ({ campaignCanPlan: vi.fn(), generateBriefPlan: vi.fn() }))
vi.mock('./editorial', async (original) => ({ ...(await original<typeof import('./editorial')>()), installPlanSlots: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ createServiceClient: vi.fn() }))

const { crawlWebsite } = await import('@/lib/analyzer/crawler')
const db = await import('@/lib/db')
const { applyStartedPlan, releaseReplacedSlots } = await import('@/lib/keyword-requests/progress')
const { campaignCanPlan, generateBriefPlan } = await import('@/lib/planning/brief-plan')
const { installPlanSlots } = await import('./editorial')
const { checkCycleCompletion, clearPlan, startCycle } = await import('./cycle-manager')
const { CAMPAIGN, briefItem } = await import('@/lib/planning/planning.fixture')

const HOUR = 3_600_000
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString()

const campaign = { ...CAMPAIGN, is_active: true, cycle_auto_renew: true, cycle_duration_days: 14, last_crawl_at: ago(2) }
const ended = (overrides: Record<string, unknown> = {}) =>
  ({ id: 'plan-1', campaign_id: campaign.id, cycle_number: 3, status: 'executing', campaign, ...overrides }) as never

const ITEMS = [
  briefItem('plombier troyes', { id: 'a', subject_id: 's1', estimated_word_count: 900 }),
  briefItem('fuite troyes', { id: 'b', subject_id: 's2', estimated_word_count: 700 }),
]

beforeEach(() => {
  vi.resetAllMocks()
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {})
  vi.mocked(db.getCampaignsWithExpiringCycles).mockResolvedValue([ended()])
  vi.mocked(db.createCyclePlan).mockImplementation(async (payload) => ({ id: 'plan-2', created_at: 'now', ...payload }) as CyclePlan)
  vi.mocked(campaignCanPlan).mockResolvedValue(true)
  vi.mocked(generateBriefPlan).mockResolvedValue({ kind: 'planned', items: ITEMS })
  vi.mocked(installPlanSlots).mockResolvedValue(new Set(['a', 'b']))
  vi.mocked(applyStartedPlan).mockResolvedValue({ written: 0, setAside: 0 })
  vi.mocked(releaseReplacedSlots).mockResolvedValue(0)
})

describe('un cycle qui finit', () => {
  it('le suivant part des sujets valides : plan, creneaux, puis campagne', async () => {
    await checkCycleCompletion()

    expect(db.updateCyclePlan).toHaveBeenCalledWith('plan-1', { status: 'completed' })
    expect(db.createCyclePlan).toHaveBeenCalledWith(expect.objectContaining({ cycle_number: 4, status: 'executing', total_pages: 2, total_estimated_words: 1600 }))
    expect(vi.mocked(installPlanSlots).mock.calls[0][1].map((slot) => slot.subject_id)).toEqual(['s1', 's2'])
    expect(db.updateCampaign).toHaveBeenLastCalledWith(campaign.id, { current_cycle_id: 'plan-2' })
  })

  it('sans sujet valide ni demande : rien ne bouge, et le site n est meme pas relu', async () => {
    vi.mocked(db.getCampaignsWithExpiringCycles).mockResolvedValue([ended({ campaign: { ...campaign, last_crawl_at: ago(300) } })])
    vi.mocked(campaignCanPlan).mockResolvedValue(false)
    await checkCycleCompletion()

    expect(crawlWebsite).not.toHaveBeenCalled()
    expect(generateBriefPlan).not.toHaveBeenCalled()
    expect(db.updateCyclePlan).not.toHaveBeenCalled()
  })

  it('un plan qui ne s ecrit pas laisse le cycle termine en place : le passage suivant reessaie', async () => {
    vi.mocked(generateBriefPlan).mockRejectedValue(new Error('modele injoignable'))
    await checkCycleCompletion()
    vi.mocked(generateBriefPlan).mockResolvedValue({ kind: 'no_subject' })
    await checkCycleCompletion()

    expect(db.updateCyclePlan).not.toHaveBeenCalled()
    expect(db.createCyclePlan).not.toHaveBeenCalled()
    expect(installPlanSlots).not.toHaveBeenCalled()
  })

  it('le site lu dans la journee ne l est pas de nouveau ; plus ancien, il l est', async () => {
    vi.mocked(crawlWebsite).mockResolvedValue({ pages: [], truncated: false } as never)
    await checkCycleCompletion()
    expect(crawlWebsite).not.toHaveBeenCalled()

    vi.mocked(db.getCampaignsWithExpiringCycles).mockResolvedValue([ended({ campaign: { ...campaign, last_crawl_at: ago(25) } })])
    await checkCycleCompletion()
    expect(crawlWebsite).toHaveBeenCalledTimes(1)
  })

  it('un plan deja remplace par un autre est clos, jamais renouvele', async () => {
    vi.mocked(db.getCampaignsWithExpiringCycles).mockResolvedValue([ended({ id: 'plan-0' })])
    await checkCycleCompletion()
    expect(db.updateCyclePlan).toHaveBeenCalledExactlyOnceWith('plan-0', { status: 'completed' })
    expect(generateBriefPlan).not.toHaveBeenCalled()
  })

  it('une campagne en pause ne prevoit rien de nouveau', async () => {
    vi.mocked(db.getCampaignsWithExpiringCycles).mockResolvedValue([ended({ campaign: { ...campaign, is_active: false } })])
    await checkCycleCompletion()
    expect(campaignCanPlan).not.toHaveBeenCalled()
    expect(db.updateCyclePlan).not.toHaveBeenCalled()
  })

  it('une campagne en panne n empeche pas la suivante', async () => {
    vi.mocked(db.getCampaignsWithExpiringCycles).mockResolvedValue([ended(), ended()])
    vi.mocked(generateBriefPlan).mockRejectedValueOnce(new Error('panne'))
    await checkCycleCompletion()
    expect(db.createCyclePlan).toHaveBeenCalledTimes(1)
  })
})

describe('un plan qui demarre', () => {
  it('un sujet repris entre le brouillon et la confirmation : sa page quitte le plan, et ses mots', async () => {
    vi.mocked(installPlanSlots).mockResolvedValue(new Set(['b']))
    const skipped = briefItem('adresse prise', { id: 'c', estimated_word_count: 0, action: { kind: 'skip', reasons: ['adresse prise'] } })

    const started = await startCycle(campaign, { id: 'plan-2', created_at: 'now' }, [...ITEMS, skipped])

    const kept = [ITEMS[1], skipped]
    expect(db.updateCyclePlan).toHaveBeenCalledWith('plan-2', { plan_data: kept, total_pages: 2, total_estimated_words: 700 })
    expect(applyStartedPlan).toHaveBeenCalledWith(expect.objectContaining({ planId: 'plan-2', items: kept }))
    expect(started).toEqual(kept)
  })

  it('celui qu il remplace est clos, une fois ses creneaux partis', async () => {
    await startCycle(campaign, { id: 'plan-2', created_at: 'now' }, ITEMS)
    expect(db.updateCyclePlan).toHaveBeenLastCalledWith('plan-1', { status: 'completed' })
    expect(vi.mocked(db.updateCyclePlan).mock.invocationCallOrder.at(-1)).toBeGreaterThan(vi.mocked(installPlanSlots).mock.invocationCallOrder[0])
  })

  it('les demandes du client ne l arretent jamais', async () => {
    vi.mocked(releaseReplacedSlots).mockRejectedValue(new Error('base occupee'))
    vi.mocked(applyStartedPlan).mockRejectedValue(new Error('base occupee'))
    await startCycle(campaign, { id: 'plan-2', created_at: 'now' }, ITEMS)
    expect(db.updateCampaign).toHaveBeenCalledWith(campaign.id, { current_cycle_id: 'plan-2' })
  })
})

describe('un plan qu on retire', () => {
  it('ses pages non ecrites partent, ses demandes retournent a la file, puis il est annule', async () => {
    await clearPlan(campaign)
    expect(releaseReplacedSlots).toHaveBeenCalledWith(campaign.id)
    expect(installPlanSlots).toHaveBeenCalledWith(campaign.id, [])
    expect(db.updateCampaign).toHaveBeenCalledWith(campaign.id, { current_cycle_id: null })
    expect(db.updateCyclePlan).toHaveBeenCalledWith('plan-1', { status: 'cancelled' })
  })

  it('une campagne sans plan n a que ses creneaux a rendre', async () => {
    await clearPlan({ id: campaign.id, current_cycle_id: null })
    expect(installPlanSlots).toHaveBeenCalledWith(campaign.id, [])
    expect(db.updateCyclePlan).not.toHaveBeenCalled()
  })
})
