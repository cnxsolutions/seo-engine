// ─────────────────────────────────────────────────────────────────────────────
// L13 — a slot whose subject is taken changes subject, against the LOCAL
// Supabase: replace_slot_subject (032). The plan item and the slot together,
// back to `planned` at zero attempts; and every writer that may cross it — the
// operator's « Relancer », a second replacement, the end of the cycle, a
// client's request — keeps what it holds.
//
// Each case builds its own campaign under Plomberie Martin (request-fixtures),
// with a running plan of six pages and their slots; the demonstration rows are
// never touched. Everything carries STAMP and is deleted in afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import type { Client } from 'pg'
import { randomUUID } from 'node:crypto'
import { connect } from '../scripts/db-connect.mjs'
import { replaceSlotSubject, type ReplaceSlotSubjectParams } from '@/lib/scheduler/editorial'
import type { PlanItemBrief } from '@/lib/types'
import { MARTIN, cleanUp, request as insertRequest, scenario as buildScenario, type Scenario } from './request-fixtures.db'

const STAMP = Date.now().toString(36)

let db: Client
const campaigns: string[] = []
const generations: string[] = []

const scenario = () => buildScenario(db, STAMP, campaigns)

async function planItems(plan: string): Promise<PlanItemBrief[]> {
  const { rows } = await db.query<{ plan_data: PlanItemBrief[] }>('select plan_data from public.cycle_plans where id = $1', [plan])
  return rows[0].plan_data
}

async function slotOf(s: Scenario, name: string) {
  const { rows } = await db.query(
    `select id, plan_item_id, target_keyword, target_city, page_type, status, attempt_count, generation_id, error_message
       from public.editorial_calendar where campaign_id = $1 and scheduled_date = $2::date`,
    [s.campaign, s.day(name)],
  )
  return rows[0]
}

/** The slot as the scheduler leaves it after a refusal: failed, pointing at the refused generation. */
async function refused(s: Scenario, name: string): Promise<{ slotId: string; generationId: string }> {
  const generationId = randomUUID()
  generations.push(generationId)
  await db.query(
    `insert into public.generations (id, campaign_id, site_id, city, title, status, error_message)
     values ($1, $2, $3, 'Troyes', $4, 'rejected', 'Rejete par le pipeline : TITLE_NEAR_DUPLICATE: test')`,
    [generationId, s.campaign, MARTIN, `Refusee ${STAMP}`],
  )
  const slot = await slotOf(s, name)
  await db.query(
    "update public.editorial_calendar set status = 'failed', attempt_count = 1, generation_id = $1, error_message = 'Rejete par le pipeline : TITLE_NEAR_DUPLICATE: test' where id = $2",
    [generationId, slot.id],
  )
  return { slotId: slot.id, generationId }
}

function newItem(keyword: string, extra: Partial<PlanItemBrief> = {}): PlanItemBrief {
  return {
    id: randomUUID(),
    page_type: 'child',
    target_city: 'Troyes',
    target_keyword: keyword,
    proposed_slug: `${keyword.replace(/ /g, '-')}-${STAMP}`,
    estimated_word_count: 1100,
    action: { kind: 'create', slug: { status: 'free' } },
    replaced_subjects: [{ keyword: 'ancien sujet', reason: 'deja couvert', replaced_at: new Date().toISOString() }],
    ...extra,
  } as PlanItemBrief
}

function params(s: Scenario, name: string, overrides: Partial<ReplaceSlotSubjectParams>): ReplaceSlotSubjectParams {
  return {
    planId: s.plan,
    slotId: '',
    oldItemId: s.item(name),
    newItem: newItem('detartrage chauffe-eau troyes'),
    expectedStatus: 'failed',
    generationId: null,
    note: 'Sujet remplacé : test.',
    ...overrides,
  }
}

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
})

afterAll(async () => {
  if (!db) return
  await cleanUp(db, STAMP, campaigns)
  await db.query('delete from public.generations where id = any($1::uuid[])', [generations])
  await db.end()
})

describe('replace_slot_subject (032)', () => {
  it('apres un refus : nouvel item dans le plan, creneau prevu a zero tentative, generation refusee gardee', async () => {
    const s = await scenario()
    const { slotId, generationId } = await refused(s, 'moyen')
    const item = newItem('detartrage chauffe-eau troyes')

    expect(await replaceSlotSubject(params(s, 'moyen', { slotId, generationId, newItem: item }))).toBe('replaced')

    const items = await planItems(s.plan)
    expect(items).toHaveLength(6)
    expect(items.some((entry) => entry.id === s.item('moyen'))).toBe(false)
    const placed = items.find((entry) => entry.id === item.id) as PlanItemBrief
    expect(placed).toMatchObject({ target_keyword: item.target_keyword, scheduled_date: s.day('moyen') })
    expect(placed.replaced_subjects).toHaveLength(1)

    expect(await slotOf(s, 'moyen')).toMatchObject({
      plan_item_id: item.id,
      target_keyword: item.target_keyword,
      status: 'planned',
      attempt_count: 0,
      generation_id: null,
      error_message: 'Sujet remplacé : test.',
    })
    const { rows: [generation] } = await db.query('select status from public.generations where id = $1', [generationId])
    expect(generation.status).toBe('rejected')

    const { rows: [plan] } = await db.query('select total_estimated_words from public.cycle_plans where id = $1', [s.plan])
    expect(plan.total_estimated_words).toBe(5 * 900 + 1100)
  })

  it('avant redaction : le creneau tout juste reclame, sans generation', async () => {
    const s = await scenario()
    const slot = await slotOf(s, 'bas')
    await db.query("update public.editorial_calendar set status = 'generating', attempt_count = 1 where id = $1", [slot.id])
    expect(await replaceSlotSubject(params(s, 'bas', { slotId: slot.id, expectedStatus: 'generating' }))).toBe('replaced')
    expect(await slotOf(s, 'bas')).toMatchObject({ status: 'planned', attempt_count: 0 })
  })

  it("l'operateur a relance le creneau entre-temps : rien n'est remplace", async () => {
    const s = await scenario()
    const { slotId, generationId } = await refused(s, 'haut')
    const before = await planItems(s.plan)
    // retryFailedSlot : planned, generation detachee.
    await db.query("update public.editorial_calendar set status = 'planned', attempt_count = 0, generation_id = null where id = $1", [slotId])

    expect(await replaceSlotSubject(params(s, 'haut', { slotId, generationId }))).toBe('slot_moved')
    expect(await planItems(s.plan)).toEqual(before)
    expect((await slotOf(s, 'haut')).plan_item_id).toBe(s.item('haut'))
  })

  it("une autre generation que celle attendue : le creneau a ete repris, rien n'est remplace", async () => {
    const s = await scenario()
    const { slotId } = await refused(s, 'tard')
    expect(await replaceSlotSubject(params(s, 'tard', { slotId, generationId: randomUUID() }))).toBe('slot_moved')
  })

  it('un autre creneau du cycle vise deja ce mot-cle : keyword_taken, plan intact', async () => {
    const s = await scenario()
    const { slotId, generationId } = await refused(s, 'bas')
    const before = await planItems(s.plan)
    const taken = before.find((entry) => entry.id === s.item('moyen'))?.target_keyword as string

    expect(await replaceSlotSubject(params(s, 'bas', { slotId, generationId, newItem: newItem(`  ${taken.toUpperCase()} `) }))).toBe('keyword_taken')
    expect(await planItems(s.plan)).toEqual(before)
  })

  it("le sujet d'une demande de client ne se remplace pas", async () => {
    const s = await scenario()
    const { slotId, generationId } = await refused(s, 'moyen')
    const req = await insertRequest(db, STAMP, s.campaign, 'deja prevue', { status: 'scheduled', reasonCode: 'PLACED_IN_CYCLE' })
    await db.query('update public.keyword_requests set plan_item_id = $1 where id = $2', [s.item('moyen'), req.id])
    expect(await replaceSlotSubject(params(s, 'moyen', { slotId, generationId }))).toBe('slot_moved')
  })

  it('un plan qui ne tourne plus : plan_gone', async () => {
    const s = await scenario()
    const { slotId, generationId } = await refused(s, 'tard')
    await db.query("update public.cycle_plans set status = 'completed' where id = $1", [s.plan])
    expect(await replaceSlotSubject(params(s, 'tard', { slotId, generationId }))).toBe('plan_gone')
  })

  it('refuse un item sans id neuf, sans mot-cle, ou portant une demande, et un etat attendu inconnu', async () => {
    const s = await scenario()
    const { slotId, generationId } = await refused(s, 'bas')
    const call = (overrides: Partial<ReplaceSlotSubjectParams>) => replaceSlotSubject(params(s, 'bas', { slotId, generationId, ...overrides }))

    await expect(call({ newItem: newItem('x y', { id: s.item('bas') }) })).rejects.toThrow(/id neuf/)
    await expect(call({ newItem: newItem('   ') })).rejects.toThrow(/mot-cle/)
    await expect(call({ newItem: newItem('x y', { client_request_id: randomUUID() }) })).rejects.toThrow(/demande/)
    await expect(call({ expectedStatus: 'published' as ReplaceSlotSubjectParams['expectedStatus'] })).rejects.toThrow(/etat attendu/)
  })

  it('est refusee a la cle publique', async () => {
    const response = await fetch(`${inject('supabaseApiUrl')}/rest/v1/rpc/replace_slot_subject`, {
      method: 'POST',
      headers: { apikey: inject('supabaseAnonKey'), Authorization: `Bearer ${inject('supabaseAnonKey')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_plan_id: randomUUID(), p_slot_id: randomUUID(), p_old_item_id: 'x', p_new_item: {},
        p_expected_status: 'failed', p_generation_id: null, p_note: '',
      }),
    })
    expect(response.ok).toBe(false)
  })
})
