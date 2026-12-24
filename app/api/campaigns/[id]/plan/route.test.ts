// ─────────────────────────────────────────────────────────────────────────────
// /api/campaigns/[id]/plan — tests
// SEO Engine - A plan starts from validated subjects, or says why there is none.
// ─────────────────────────────────────────────────────────────────────────────

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { briefItem } from '@/lib/planning/planning.fixture'

vi.mock('@/lib/db', () => ({
  createCyclePlan: vi.fn(),
  getActiveCyclePlan: vi.fn(),
  getCampaignById: vi.fn(),
  getCyclePlanById: vi.fn(),
  getLatestCyclePlan: vi.fn(),
  updateCyclePlan: vi.fn(),
}))
vi.mock('@/lib/keywords/campaign-store', () => ({ countQueue: vi.fn() }))
vi.mock('@/lib/planning/brief-plan', () => ({ generateBriefPlan: vi.fn() }))
vi.mock('@/lib/scheduler/cycle-manager', () => ({
  startCycle: vi.fn(),
  planTotals: (items: unknown[]) => ({ total_pages: items.length, total_estimated_words: 0 }),
}))
vi.mock('@/lib/supabase', () => ({ createServiceClient: vi.fn() }))

const db = await import('@/lib/db')
const { countQueue } = await import('@/lib/keywords/campaign-store')
const { generateBriefPlan } = await import('@/lib/planning/brief-plan')
const { startCycle } = await import('@/lib/scheduler/cycle-manager')
const { GET, PATCH, POST } = await import('./route')

const context = { params: Promise.resolve({ id: 'c1' }) }
const send = (body: unknown) => new NextRequest('http://localhost/api/campaigns/c1/plan', { method: 'POST', body: JSON.stringify(body) })
const draft = (plan_data: unknown[]) => ({ id: 'plan-1', campaign_id: 'c1', status: 'draft', plan_data })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.mocked(db.getCampaignById).mockResolvedValue({ id: 'c1' } as never)
  vi.mocked(db.createCyclePlan).mockImplementation(async (payload) => ({ id: 'plan-2', ...payload }) as never)
})

describe('GET', () => {
  it('le plan en cours, sinon le dernier, et les sujets qui attendent derriere', async () => {
    vi.mocked(db.getActiveCyclePlan).mockResolvedValue(null)
    vi.mocked(db.getLatestCyclePlan).mockResolvedValue(draft([]) as never)
    vi.mocked(countQueue).mockResolvedValue({ validated: 3, proposed: 12, researching: false })

    const res = await GET(new NextRequest('http://localhost'), context)
    expect(await res.json()).toMatchObject({ plan: { id: 'plan-1' }, queue: { validated: 3, proposed: 12 } })
  })
})

describe('POST', () => {
  it('ecrit un brouillon, a la suite du dernier cycle, et dit combien de jours il avait', async () => {
    vi.mocked(db.getLatestCyclePlan).mockResolvedValue({ cycle_number: 4 } as never)
    vi.mocked(generateBriefPlan).mockResolvedValue({ kind: 'planned', items: [briefItem('plombier troyes')], days: 7 })

    const res = await POST(send({ cycle_duration_days: 30 }), context)

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ days: 7, plan: { cycle_number: 5, status: 'draft', total_pages: 1 } })
    expect(generateBriefPlan).toHaveBeenCalledWith({ campaign: { id: 'c1' }, cycleDays: 30 })
  })

  it.each([
    ['no_subject', 'Aucun sujet validé'],
    ['no_day', 'Aucun jour de publication'],
  ] as const)('%s : le refus dit quoi faire, aucun plan n est ecrit', async (kind, words) => {
    vi.mocked(generateBriefPlan).mockResolvedValue({ kind })
    const res = await POST(send({}), context)
    expect(res.status).toBe(422)
    expect((await res.json()).error).toContain(words)
    expect(db.createCyclePlan).not.toHaveBeenCalled()
  })
})

describe('PATCH', () => {
  it('confirmer demarre le cycle avec le plan enregistre, jamais avec des pages envoyees par le navigateur', async () => {
    const items = [briefItem('plombier troyes', { subject_id: 's1' }), briefItem('fuite troyes', { client_request_id: 'r1' })]
    vi.mocked(db.getCyclePlanById).mockResolvedValue(draft(items) as never)

    const res = await PATCH(send({ action: 'confirm', plan_id: 'plan-1', plan_data: [briefItem('autre chose')] }), context)

    expect(res.status).toBe(200)
    expect(startCycle).toHaveBeenCalledWith({ id: 'c1' }, expect.objectContaining({ id: 'plan-1' }), items)
  })

  it('un brouillon d avant le choix des sujets ne demarre pas ; une page ecartee n y change rien', async () => {
    const skipped = briefItem('page ecartee', { action: { kind: 'skip', reasons: ['adresse prise'] } })
    vi.mocked(db.getCyclePlanById).mockResolvedValue(draft([skipped, briefItem('sujet devine')]) as never)
    expect((await PATCH(send({ action: 'confirm', plan_id: 'plan-1' }), context)).status).toBe(409)
    expect(startCycle).not.toHaveBeenCalled()

    vi.mocked(db.getCyclePlanById).mockResolvedValue(draft([skipped, briefItem('plombier troyes', { subject_id: 's1' })]) as never)
    expect((await PATCH(send({ action: 'confirm', plan_id: 'plan-1' }), context)).status).toBe(200)
  })

  it('le plan d une autre campagne est introuvable', async () => {
    vi.mocked(db.getCyclePlanById).mockResolvedValue({ ...draft([]), campaign_id: 'c2' } as never)
    expect((await PATCH(send({ action: 'reject', plan_id: 'plan-1' }), context)).status).toBe(404)
    expect(db.updateCyclePlan).not.toHaveBeenCalled()
  })

  it('rejeter annule le brouillon ; modifier un brief n existe plus', async () => {
    vi.mocked(db.getCyclePlanById).mockResolvedValue(draft([]) as never)
    expect((await PATCH(send({ action: 'reject', plan_id: 'plan-1' }), context)).status).toBe(200)
    expect(db.updateCyclePlan).toHaveBeenCalledWith('plan-1', { status: 'cancelled' })
    expect((await PATCH(send({ action: 'update', plan_id: 'plan-1', plan_data: [] }), context)).status).toBe(400)
  })
})
