// A whole cycle, from the queue to the briefs: what is read, what is refused,
// what is settled at once. The model, the database and the site are simulated.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/ai/provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ai/provider')>()),
  generateJson: vi.fn(),
}))
vi.mock('@/lib/existing/inventory', () => ({ loadSiteInventory: vi.fn() }))
vi.mock('@/lib/geo/zone-towns', () => ({ zoneTowns: vi.fn() }))
vi.mock('@/lib/google/performance', () => ({ recentQueryStats: vi.fn() }))
vi.mock('@/lib/keyword-requests/repository', () => ({ listWaitingRequests: vi.fn(), advanceRequests: vi.fn() }))
vi.mock('@/lib/keywords/campaign-store', () => ({ plannableSubjects: vi.fn(), coverSubject: vi.fn() }))
vi.mock('@/lib/offer/repository', () => ({ getValidatedOffer: vi.fn() }))

import { generateJson } from '@/lib/ai/provider'
import { loadSiteInventory } from '@/lib/existing/inventory'
import { zoneTowns } from '@/lib/geo/zone-towns'
import { recentQueryStats } from '@/lib/google/performance'
import { advanceRequests, listWaitingRequests } from '@/lib/keyword-requests/repository'
import { coverSubject, plannableSubjects } from '@/lib/keywords/campaign-store'
import { getValidatedOffer } from '@/lib/offer/repository'
import type { Campaign } from '@/lib/types'
import { campaignCanPlan, generateBriefPlan } from './brief-plan'
import { CAMPAIGN, pageEntry, siteWith, subject } from './planning.fixture'

const REQUEST = { id: 'request-1', keyword: 'salle de bain', city: null, desired_by: null, created_at: '2026-12-20T10:00:00Z', deferred_cycles: 0 }

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T09:00:00Z') })
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.mocked(generateJson).mockResolvedValue('{"items":[]}')
  vi.mocked(loadSiteInventory).mockResolvedValue(siteWith([pageEntry()]))
  vi.mocked(zoneTowns).mockResolvedValue({ names: ['Troyes', 'Sainte-Savine'], cities: ['Troyes', 'Sainte-Savine'] } as Awaited<ReturnType<typeof zoneTowns>>)
  vi.mocked(recentQueryStats).mockResolvedValue([])
  vi.mocked(getValidatedOffer).mockResolvedValue(null)
  vi.mocked(listWaitingRequests).mockResolvedValue([])
  vi.mocked(plannableSubjects).mockResolvedValue([])
  vi.mocked(advanceRequests).mockResolvedValue([])
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const plan = (campaign: Campaign = CAMPAIGN, cycleDays = 14) => generateBriefPlan({ campaign, cycleDays })

describe('generateBriefPlan', () => {
  it('writes one brief per validated subject, and says how many days the calendar had', async () => {
    vi.mocked(plannableSubjects).mockResolvedValue([subject('chauffe eau troyes'), subject('fuite eau troyes')])
    const written = await plan()
    expect(written).toMatchObject({ kind: 'planned', days: 7 })
    if (written.kind !== 'planned') return
    expect(written.items.map(({ scheduled_date, target_keyword }) => [scheduled_date, target_keyword])).toEqual([
      ['2026-12-24', 'chauffe eau troyes'],
      ['2026-12-26', 'fuite eau troyes'],
    ])
    expect(plannableSubjects).toHaveBeenCalledWith(CAMPAIGN.id, { atCycleStart: true })
    expect(generateJson).toHaveBeenCalledTimes(1)
  })

  it('an empty queue plans nothing, and reads neither the site nor the model', async () => {
    vi.mocked(plannableSubjects).mockResolvedValue([subject('chauffe eau troyes', { validated: false })])
    expect(await plan()).toEqual({ kind: 'no_subject' })
    expect(loadSiteInventory).not.toHaveBeenCalled()
    expect(generateJson).not.toHaveBeenCalled()
  })

  it('a manual frequency has no day to fill', async () => {
    vi.mocked(plannableSubjects).mockResolvedValue([subject('chauffe eau troyes')])
    expect(await plan({ ...CAMPAIGN, schedule_frequency: 'manual' })).toEqual({ kind: 'no_day' })
    expect(plannableSubjects).not.toHaveBeenCalled()
  })

  it('settles at once what the site already carries', async () => {
    vi.mocked(plannableSubjects).mockResolvedValue([subject('plombier troyes')])
    vi.mocked(listWaitingRequests).mockResolvedValue([{ ...REQUEST, keyword: 'plombier' }])
    expect(await plan()).toEqual({ kind: 'no_subject' })
    expect(coverSubject).toHaveBeenCalledWith(CAMPAIGN.id, 'subject-plombier troyes', '/plombier-troyes', [expect.stringContaining('/plombier-troyes')])
    expect(advanceRequests).toHaveBeenCalledWith([
      { id: 'request-1', from: 'deferred', status: 'covered', reason_code: 'PLAN_GUARD', reasons: [expect.stringContaining('/plombier-troyes')] },
    ])
  })

  it('a covered subject that cannot be recorded does not lose the plan', async () => {
    vi.mocked(coverSubject).mockRejectedValue(new Error('base occupée'))
    vi.mocked(plannableSubjects).mockResolvedValue([subject('plombier troyes'), subject('fuite eau troyes')])
    expect(await plan()).toMatchObject({ kind: 'planned', items: [{ target_keyword: 'fuite eau troyes' }] })
  })

  it('unreadable requests wait for the next plan; unreadable subjects stop this one', async () => {
    vi.mocked(plannableSubjects).mockResolvedValue([subject('fuite eau troyes')])
    vi.mocked(listWaitingRequests).mockRejectedValue(new Error('panne'))
    expect(await plan()).toMatchObject({ kind: 'planned' })

    vi.mocked(plannableSubjects).mockRejectedValue(new Error('sujets illisibles'))
    await expect(plan()).rejects.toThrow('sujets illisibles')
  })

  it('plans without Search Console, and the brief says so', async () => {
    vi.mocked(plannableSubjects).mockResolvedValue([subject('fuite eau troyes')])
    vi.mocked(recentQueryStats).mockRejectedValue(new Error('panne'))
    expect(await plan()).toMatchObject({ items: [{ rationale: expect.stringContaining('Search Console n’a pas pu être lue') }] })
  })
})

describe('campaignCanPlan', () => {
  it('needs a validated subject or a client request', async () => {
    expect(await campaignCanPlan('campaign-1')).toBe(false)
    vi.mocked(plannableSubjects).mockResolvedValue([subject('fuite eau troyes', { validated: false })])
    expect(await campaignCanPlan('campaign-1')).toBe(false)
    vi.mocked(listWaitingRequests).mockResolvedValue([REQUEST])
    expect(await campaignCanPlan('campaign-1')).toBe(true)
  })
})
