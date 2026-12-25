// ─────────────────────────────────────────────────────────────────────────────
// Calendrier editorial — tests
// SEO Engine - Le calendrier ne produit que ce que le plan a demande.
// ─────────────────────────────────────────────────────────────────────────────

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Campaign, PlanItemBrief } from '@/lib/types'

// ─── Double Supabase ─────────────────────────────────────────────────────────
//
// Meme principe que lib/db.test.ts : les assertions portent sur la question
// posee a la base, pas sur sa reponse.

const calls: Array<{ method: string; args: readonly unknown[] }> = []

function queryDouble(): Record<string, unknown> {
  const builder: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'lte', 'order', 'limit']) {
    builder[method] = (...args: unknown[]) => {
      calls.push({ method, args })
      return builder
    }
  }
  builder.then = (resolve: (value: { data: unknown[]; error: null; count: number }) => unknown) =>
    resolve({ data: [], error: null, count: 0 })
  return builder
}

let rpcReply: { data: string[] | null; error: { message: string } | null } = { data: [], error: null }

vi.mock('@/lib/supabase', () => ({
  createServiceClient: () => ({
    from: () => queryDouble(),
    rpc: async (...args: unknown[]) => {
      calls.push({ method: 'rpc', args })
      return rpcReply
    },
  }),
}))

const { calendarDays, installPlanSlots, listDueEditorialSlots, planItemActionKind, slotsFromPlan, writingDays } = await import('./editorial')

beforeEach(() => {
  calls.length = 0
})

// ─── Du plan aux creneaux ────────────────────────────────────────────────────
//
// Le planificateur ecrit aussi des sujets 'refresh' (une page existante a mettre
// a jour) et 'skip' (un sujet qu'il a ecarte). Le calendrier ne sait que CREER :
// un creneau tire de l'un d'eux devenait une page neuve — refusee sur une
// adresse occupee, doublon sinon.

function item(id: string, action?: PlanItemBrief['action']): PlanItemBrief {
  return {
    id,
    scheduled_date: '2026-10-12',
    page_type: 'child',
    target_city: 'Troyes',
    target_keyword: 'taxi troyes',
    ...(action ? { action } : {}),
  } as PlanItemBrief
}

describe('slotsFromPlan', () => {
  it('ne cree un creneau que pour les creations', () => {
    const slots = slotsFromPlan([
      item('creer', { kind: 'create' } as PlanItemBrief['action']),
      item('rafraichir', { kind: 'refresh' } as PlanItemBrief['action']),
      item('ecarter', { kind: 'skip', reasons: ['bloque'] } as PlanItemBrief['action']),
    ])

    expect(slots.map((slot) => slot.plan_item_id)).toEqual(['creer'])
  })

  it('garde les plans ecrits avant `action` : ce sont des creations', () => {
    expect(slotsFromPlan([item('ancien')])).toHaveLength(1)
    expect(planItemActionKind(item('ancien'))).toBe('create')
  })

  it("ecrit une page, quel que soit le type qu'un plan d'avant M2 avait choisi", () => {
    const old = { ...item('ancien-plan'), page_type: 'alternative' } as PlanItemBrief
    expect(slotsFromPlan([old])[0].page_type).toBe('child')
  })

  it('recopie le sujet dans le creneau', () => {
    const [slot] = slotsFromPlan([item('creer')])

    expect(slot).toEqual({
      plan_item_id: 'creer',
      scheduled_date: '2026-10-12',
      page_type: 'child',
      target_keyword: 'taxi troyes',
      target_city: 'Troyes',
      subject_id: null,
      client_request_id: null,
    })
  })

  it('dit quel sujet valide et quelle demande le creneau sert', () => {
    const [slot] = slotsFromPlan([{ ...item('creer'), subject_id: 'subject-1', client_request_id: 'request-1' }])
    expect(slot).toMatchObject({ subject_id: 'subject-1', client_request_id: 'request-1' })
  })
})

// ─── Une campagne desactivee s'arrete ────────────────────────────────────────

describe('listDueEditorialSlots', () => {
  it('ignore les creneaux des campagnes desactivees', async () => {
    await listDueEditorialSlots('2026-10-12', 10)

    // Jointure INTERNE : sans elle, le filtre sur la campagne vide `campaign`
    // au lieu d'ecarter le creneau, qui part quand meme.
    expect(calls.find((call) => call.method === 'select')?.args[0]).toContain('campaigns!inner')
    expect(calls.filter((call) => call.method === 'eq').map((call) => call.args)).toContainEqual(['campaign.is_active', true])
  })
})

// ─── Les creneaux d'un cycle qui commence ────────────────────────────────────

describe('installPlanSlots', () => {
  it("rend les items qui ont eu leur creneau : un sujet pris entre-temps n'y est pas", async () => {
    rpcReply = { data: ['creer'], error: null }
    const slots = slotsFromPlan([item('creer'), item('pris')])
    expect(await installPlanSlots('c1', slots)).toEqual(new Set(['creer']))
    expect(calls).toEqual([{ method: 'rpc', args: ['install_plan_slots', { p_campaign_id: 'c1', p_slots: slots }] }])
  })

  it('un refus de la base remonte : le cycle ne demarre pas sans calendrier', async () => {
    rpcReply = { data: null, error: { message: 'sujet deja au calendrier' } }
    await expect(installPlanSlots('c1', [])).rejects.toThrow('sujet deja au calendrier')
  })
})

// ─── Les jours de publication d'un cycle ─────────────────────────────────────

describe('calendarDays', () => {
  // Un mardi.
  const start = new Date('2026-12-01T00:00:00')
  const campaign = (schedule_frequency: Campaign['schedule_frequency'], schedule_days: number[] = []) => ({ schedule_frequency, schedule_days })

  it('un jour sur deux pendant deux semaines : sept pages, du premier jour', () => {
    const days = calendarDays(campaign('every_2_days'), start, 14)
    expect(days).toEqual(['2026-12-01', '2026-12-03', '2026-12-05', '2026-12-07', '2026-12-09', '2026-12-11', '2026-12-13'])
  })

  it("une campagne manuelle, ou un cycle plus court que sa frequence, n'a aucun jour", () => {
    expect(calendarDays(campaign('manual'), start, 14)).toEqual([])
    expect(calendarDays(campaign('monthly'), start, 14)).toEqual([])
    expect(calendarDays(campaign('monthly'), start, 30)).toEqual(['2026-12-01'])
  })

  it('une frequence choisie garde ses jours de semaine, dans le cycle seulement', () => {
    // Lundi et jeudi.
    expect(calendarDays(campaign('custom', [1, 4]), start, 14)).toEqual(['2026-12-03', '2026-12-07', '2026-12-10', '2026-12-14'])
  })

  it('jamais plus de soixante pages, si long que soit le cycle', () => {
    expect(calendarDays(campaign('daily'), start, 90)).toHaveLength(60)
  })
})

// ─── Les jours d'un plan ecrit maintenant ────────────────────────────────────

describe('writingDays', () => {
  const NOW = new Date(2026, 11, 25, 20, 45)

  it('commence demain, sur la periode de la campagne', () => {
    expect(writingDays({ schedule_frequency: 'daily', cycle_duration_days: 3 }, NOW)).toEqual(['2026-12-26', '2026-12-27', '2026-12-28'])
    expect(writingDays({ schedule_frequency: 'every_2_days', cycle_duration_days: 8 }, NOW)).toEqual(['2026-12-26', '2026-12-28', '2026-12-30', '2027-01-01'])
  })

  it('compte quatorze jours sans periode choisie, et aucun sans rythme', () => {
    expect(writingDays({ schedule_frequency: 'daily' }, NOW)).toHaveLength(14)
    expect(writingDays({ schedule_frequency: 'manual', cycle_duration_days: 14 }, NOW)).toEqual([])
  })
})
