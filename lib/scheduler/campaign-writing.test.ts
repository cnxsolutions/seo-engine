// ─────────────────────────────────────────────────────────────────────────────
// Launching, pausing, resuming a campaign (U3) — tests
// SEO Engine - The order of the writes is the rule: active comes last.
// ─────────────────────────────────────────────────────────────────────────────

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Campaign, CyclePlan } from '@/lib/types'

vi.mock('@/lib/db', () => ({ createCyclePlan: vi.fn(), getCampaignById: vi.fn(), getLatestCyclePlan: vi.fn(), updateCampaign: vi.fn() }))
vi.mock('@/lib/planning/brief-plan', () => ({ generateBriefPlan: vi.fn() }))
vi.mock('./cycle-manager', () => ({
  clearPlan: vi.fn(),
  startCycle: vi.fn(),
  planTotals: (items: unknown[]) => ({ total_pages: items.length, total_estimated_words: 0 }),
}))
vi.mock('@/lib/supabase', () => ({ createServiceClient: vi.fn() }))

const db = await import('@/lib/db')
const { generateBriefPlan } = await import('@/lib/planning/brief-plan')
const { clearPlan, startCycle } = await import('./cycle-manager')
const { launchWriting, pauseCampaign, resumeCampaign } = await import('./campaign-writing')
const { CAMPAIGN, briefItem } = await import('@/lib/planning/planning.fixture')

const ID = CAMPAIGN.id
const PAUSED: Campaign = { ...CAMPAIGN, is_active: false }
const ITEMS = [briefItem('plombier troyes', { subject_id: 's1' }), briefItem('fuite troyes', { subject_id: 's2' })]
const NO_ADDRESS = briefItem('adresse prise', { action: { kind: 'skip', reasons: ['adresse prise'] } })
const RESUMES = [ID, { is_active: true }]

/** What was written, in order. */
const steps: string[] = []

beforeEach(() => {
  vi.resetAllMocks()
  steps.length = 0
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.mocked(db.getCampaignById).mockResolvedValue({ ...CAMPAIGN, is_active: true })
  vi.mocked(db.getLatestCyclePlan).mockResolvedValue({ cycle_number: 4 } as CyclePlan)
  vi.mocked(db.createCyclePlan).mockImplementation(async (payload) => ({ id: 'plan-2', created_at: 'now', ...payload }) as CyclePlan)
  vi.mocked(db.updateCampaign).mockImplementation(async (_id, values) => { steps.push(`campaign ${JSON.stringify(values)}`) })
  vi.mocked(generateBriefPlan).mockResolvedValue({ kind: 'planned', items: ITEMS })
  vi.mocked(startCycle).mockImplementation(async (_campaign, _plan, items) => { steps.push('plan starts'); return items })
  vi.mocked(clearPlan).mockImplementation(async () => { steps.push('plan cleared') })
})

describe('launchWriting', () => {
  it('writes a plan after the last one and starts it: one page per chosen subject', async () => {
    expect(await launchWriting(ID)).toEqual({ kind: 'launched', pages: 2 })
    expect(db.createCyclePlan).toHaveBeenCalledWith(expect.objectContaining({ campaign_id: ID, cycle_number: 5, status: 'draft', cycle_duration_days: 14, total_pages: 2 }))
    expect(startCycle).toHaveBeenCalledWith(expect.objectContaining({ id: ID }), expect.objectContaining({ id: 'plan-2' }), ITEMS)
    expect(steps).toEqual(['plan starts'])
  })

  it('counts the pages that got their place, not those left aside', async () => {
    vi.mocked(startCycle).mockResolvedValue([ITEMS[1], NO_ADDRESS])
    expect(await launchWriting(ID)).toEqual({ kind: 'launched', pages: 1 })
  })

  it('resumes a paused campaign, once its new plan is in place', async () => {
    vi.mocked(db.getCampaignById).mockResolvedValue(PAUSED)
    await launchWriting(ID)
    expect(steps).toEqual(['plan starts', 'campaign {"is_active":true}'])
  })

  it.each(['no_subject', 'no_day'] as const)('%s: nothing is written, a paused campaign stays paused', async (kind) => {
    vi.mocked(db.getCampaignById).mockResolvedValue(PAUSED)
    vi.mocked(generateBriefPlan).mockResolvedValue({ kind })
    expect(await launchWriting(ID)).toEqual({ kind })
    expect(db.createCyclePlan).not.toHaveBeenCalled()
    expect(steps).toEqual([])
  })

  it('a second click while the plan is being written is refused; the next one is not', async () => {
    const [first, second] = await Promise.all([launchWriting(ID), launchWriting(ID)])
    expect([first.kind, second.kind]).toEqual(['launched', 'busy'])
    expect(db.createCyclePlan).toHaveBeenCalledTimes(1)
    vi.mocked(generateBriefPlan).mockRejectedValueOnce(new Error('modele injoignable'))
    await expect(launchWriting(ID)).rejects.toThrow('modele injoignable')
    expect((await launchWriting(ID)).kind).toBe('launched')
  })

  it('an unknown campaign is said unknown', async () => {
    vi.mocked(db.getCampaignById).mockResolvedValue(null)
    expect(await launchWriting(ID)).toEqual({ kind: 'not_found' })
  })
})

describe('resumeCampaign', () => {
  beforeEach(() => vi.mocked(db.getCampaignById).mockResolvedValue(PAUSED))

  it('with chosen subjects: a new plan first, active last', async () => {
    expect(await resumeCampaign(ID)).toEqual({ kind: 'resumed', pages: 2 })
    expect(steps).toEqual(['plan starts', 'campaign {"is_active":true}'])
  })

  it.each(['no_subject', 'no_day'] as const)('%s: the old pages leave the calendar before it is active', async (kind) => {
    vi.mocked(generateBriefPlan).mockResolvedValue({ kind })
    expect(await resumeCampaign(ID)).toEqual({ kind: 'resumed', pages: 0 })
    expect(steps).toEqual(['plan cleared', 'campaign {"is_active":true}'])
  })

  it('a plan that cannot be written, or old pages that cannot be removed, leave it paused', async () => {
    vi.mocked(generateBriefPlan).mockRejectedValueOnce(new Error('modele injoignable'))
    await expect(resumeCampaign(ID)).rejects.toThrow('modele injoignable')
    vi.mocked(generateBriefPlan).mockResolvedValue({ kind: 'no_subject' })
    vi.mocked(clearPlan).mockRejectedValue(new Error('base occupee'))
    await expect(resumeCampaign(ID)).rejects.toThrow('base occupee')
    expect(db.updateCampaign).not.toHaveBeenCalledWith(...RESUMES)
  })

  it('an active campaign keeps its plan', async () => {
    vi.mocked(db.getCampaignById).mockResolvedValue({ ...CAMPAIGN, is_active: true })
    expect(await resumeCampaign(ID)).toEqual({ kind: 'resumed', pages: 0 })
    expect(generateBriefPlan).not.toHaveBeenCalled()
    expect(steps).toEqual([])
  })
})

describe('pauseCampaign', () => {
  it('stops the campaign and touches nothing else', async () => {
    expect(await pauseCampaign(ID)).toBe(true)
    expect(steps).toEqual(['campaign {"is_active":false}'])
    vi.mocked(db.getCampaignById).mockResolvedValue(null)
    expect(await pauseCampaign(ID)).toBe(false)
  })
})
