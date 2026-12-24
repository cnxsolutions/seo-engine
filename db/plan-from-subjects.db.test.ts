// ─────────────────────────────────────────────────────────────────────────────
// M5b — the calendar takes its pages from the validated subjects, against the
// LOCAL Supabase (migration 047): the slots of a cycle that starts, a subject
// that follows its slot through the triggers, the page that covers it, the
// replacement and the client request that carry one, and the rights.
//
// Each case builds its own campaign under Plomberie Martin (request-fixtures),
// with a running plan of six pages and their slots, none of them carrying a
// subject: the calendars written before M5. Everything is deleted in afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { placeInCurrentCycle } from '@/lib/keyword-requests/placement'
import { countQueue, coverSubject, plannableSubjects } from '@/lib/keywords/campaign-store'
import { briefItem } from '@/lib/planning/planning.fixture'
import { installPlanSlots, replaceSlotSubject, slotsFromPlan } from '@/lib/scheduler/editorial'
import type { PlanItemBrief } from '@/lib/types'
import { connect } from '../scripts/db-connect.mjs'
import { MARTIN, cleanUp, placementDeps, request as insertRequest, scenario as buildScenario } from './request-fixtures.db'

const STAMP = Date.now().toString(36)

let db: Client
const campaigns: string[] = []
const generations: string[] = []

const scenario = () => buildScenario(db, STAMP, campaigns)

/** A subject of the campaign and the searches it holds, as the keyword research leaves them. */
async function subject(campaign: string, words: string, extra: { status?: string; score?: number; variants?: string[] } = {}): Promise<string> {
  const keyword = `${words} ${STAMP}`
  const { rows: [row] } = await db.query<{ id: string }>(
    `insert into public.keyword_subjects (campaign_id, site_id, main_keyword, main_keyword_normalized, intent, score, status)
     values ($1, $2, $3, $3, 'transactional', $4, $5) returning id`,
    [campaign, MARTIN, keyword, extra.score ?? 50, extra.status ?? 'validated'],
  )
  for (const text of [keyword, ...(extra.variants ?? []).map((variant) => `${variant} ${STAMP}`)]) {
    await db.query(
      `insert into public.campaign_keywords (campaign_id, site_id, keyword, keyword_normalized, origin, subject_id, status)
       values ($1, $2, $3, $3, 'google_ads', $4, $5)`,
      [campaign, MARTIN, text, row.id, extra.status === 'discarded' ? 'discarded' : 'kept'],
    )
  }
  return row.id
}

async function subjectRow(id: string) {
  const { rows } = await db.query('select status, covered_by, coverage_evidence, generation_id from public.keyword_subjects where id = $1', [id])
  return rows[0]
}
const statusOf = async (id: string) => (await subjectRow(id)).status

const page = (words: string, extra: Partial<PlanItemBrief> = {}) => briefItem(`${words} ${STAMP}`, { id: randomUUID(), ...extra })
const install = (campaign: string, items: PlanItemBrief[]) => installPlanSlots(campaign, slotsFromPlan(items))

async function slotOf(itemId: string) {
  const { rows } = await db.query('select id, status, subject_id, target_keyword, scheduled_date::text from public.editorial_calendar where plan_item_id = $1', [itemId])
  return rows[0]
}
const setSlot = (itemId: string, status: string) =>
  db.query('update public.editorial_calendar set status = $2 where plan_item_id = $1', [itemId, status])

/** One validated subject on one slot of a cycle that has just started. */
async function planned(words: string) {
  const s = await scenario()
  const id = await subject(s.campaign, words)
  const item = page(words, { subject_id: id })
  await install(s.campaign, [item])
  return { s, id, item }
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

describe('un cycle qui commence (install_plan_slots)', () => {
  it('ses creneaux remplacent les non produits ; seuls les sujets libres et les demandes du client entrent', async () => {
    const s = await scenario()
    const free = await subject(s.campaign, 'libre')
    const undecided = await subject(s.campaign, 'pas tranche', { status: 'proposed' })
    const discarded = await subject(s.campaign, 'ecarte', { status: 'discarded' })
    const asked = await subject(s.campaign, 'demande', { status: 'proposed' })
    const requestId = randomUUID()
    const items = {
      free: page('libre', { subject_id: free }),
      undecided: page('pas tranche', { subject_id: undecided }),
      discarded: page('ecarte', { subject_id: discarded }),
      orphan: page('sans sujet'),
      asked: page('demande', { subject_id: asked, client_request_id: requestId }),
      refusedButAsked: page('ecarte aussi', { subject_id: discarded, client_request_id: randomUUID() }),
    }
    await setSlot(s.item('proche'), 'published')

    const installed = await install(s.campaign, Object.values(items))

    expect(installed).toEqual(new Set([items.free.id, items.asked.id, items.refusedButAsked.id]))
    expect(await statusOf(free)).toBe('planned')
    expect(await statusOf(asked)).toBe('planned')
    expect(await statusOf(undecided)).toBe('proposed')
    expect(await statusOf(discarded)).toBe('discarded')
    expect((await slotOf(items.refusedButAsked.id)).subject_id).toBeNull()

    const { rows } = await db.query<{ status: string }>('select status from public.editorial_calendar where campaign_id = $1 order by status', [s.campaign])
    expect(rows.map((row) => row.status)).toEqual(['planned', 'planned', 'planned', 'published'])
  })

  it('le cycle suivant reprend les sujets que personne n a produits, y compris ceux en echec', async () => {
    const s = await scenario()
    const waiting = await subject(s.campaign, 'attendu', { score: 90, variants: ['variante'] })
    const failed = await subject(s.campaign, 'echoue', { score: 80 })
    const writing = await subject(s.campaign, 'en redaction', { score: 70 })
    const items = [page('attendu', { subject_id: waiting }), page('echoue', { subject_id: failed }), page('en redaction', { subject_id: writing })]
    await install(s.campaign, items)
    await setSlot(items[1].id, 'failed')
    await setSlot(items[2].id, 'generating')

    expect(await plannableSubjects(s.campaign, { atCycleStart: false })).toEqual([])
    const queue = await plannableSubjects(s.campaign, { atCycleStart: true })
    expect(queue.map((entry) => entry.id)).toEqual([waiting, failed])
    expect(queue[0]).toMatchObject({ validated: true, variants: [`variante ${STAMP}`] })

    const next = page('echoue', { subject_id: failed })
    expect(await install(s.campaign, [next])).toEqual(new Set([next.id]))
    expect(await statusOf(waiting)).toBe('validated')
    expect(await statusOf(failed)).toBe('planned')
    expect(await statusOf(writing)).toBe('planned')
    // L'essai rate garde sa trace, sans retenir le sujet.
    expect(await slotOf(items[1].id)).toMatchObject({ status: 'failed', subject_id: null })
    expect(await countQueue(s.campaign)).toEqual({ validated: 1, proposed: 0, researching: false })
  })

  it('un sujet n a jamais deux creneaux ouverts, et une pose refusee ne touche a rien', async () => {
    const { s, id, item } = await planned('unique')
    await expect(install(s.campaign, [page('un', { subject_id: id }), page('deux', { subject_id: id })])).rejects.toThrow(/one_slot_per_subject/)
    expect(await slotOf(item.id)).toMatchObject({ status: 'planned', subject_id: id })
  })

  it('le sujet d une autre campagne n entre pas', async () => {
    const [first, second] = [await scenario(), await scenario()]
    const foreign = await subject(second.campaign, 'voisin')
    expect(await install(first.campaign, [page('voisin', { subject_id: foreign })])).toEqual(new Set())
    expect(await statusOf(foreign)).toBe('validated')
  })
})

describe('l etat d un sujet suit son creneau', () => {
  it('publiee par le planificateur ou plus tard, la page rend son sujet publie, pour de bon', async () => {
    const { id, item } = await planned('publie')
    const generation = randomUUID()
    generations.push(generation)
    await db.query(
      "insert into public.generations (id, site_id, city, title, status) values ($1, $2, 'Troyes', $3, 'generated')",
      [generation, MARTIN, `Page ${STAMP}`],
    )
    await db.query("update public.editorial_calendar set status = 'generated', generation_id = $2 where plan_item_id = $1", [item.id, generation])
    expect(await statusOf(id)).toBe('planned')

    // Publication differee : le creneau n'est pas touche.
    await db.query("update public.generations set status = 'published' where id = $1", [generation])
    expect(await subjectRow(id)).toMatchObject({ status: 'published', generation_id: generation })

    await db.query('delete from public.editorial_calendar where plan_item_id = $1', [item.id])
    expect(await statusOf(id)).toBe('published')
  })

  it('un creneau ecarte ou supprime rend son sujet a la file', async () => {
    const { id, item } = await planned('rendu')
    await setSlot(item.id, 'skipped')
    expect(await statusOf(id)).toBe('validated')

    const other = await planned('supprime')
    await db.query('delete from public.editorial_calendar where plan_item_id = $1', [other.item.id])
    expect(await statusOf(other.id)).toBe('validated')
  })
})

describe('une page du site porte le sujet (keyword_cover_subject)', () => {
  it('il quitte la file avec ses mots-cles et sa preuve, une fois, et n y revient pas', async () => {
    const { s, id, item } = await planned('deja traite')
    const other = await scenario()
    expect(await coverSubject(other.campaign, id, '/page', ['preuve'])).toBe(false)
    expect(await coverSubject(s.campaign, id, '/page', ['preuve'])).toBe(true)
    expect(await coverSubject(s.campaign, id, '/autre', [])).toBe(false)
    expect(await subjectRow(id)).toMatchObject({ status: 'covered', covered_by: '/page', coverage_evidence: ['preuve'] })

    const { rows } = await db.query('select status from public.campaign_keywords where subject_id = $1', [id])
    expect(rows).toEqual([{ status: 'covered' }])

    await setSlot(item.id, 'skipped')
    expect(await statusOf(id)).toBe('covered')
  })
})

describe('un creneau change de sujet', () => {
  it('replace_slot_subject : le nouveau est au plan, l ancien revient a la file ; un sujet non valide n entre pas', async () => {
    const { s, id, item } = await planned('ancien')
    const [next, undecided] = [await subject(s.campaign, 'nouveau'), await subject(s.campaign, 'a trancher', { status: 'proposed' })]
    await db.query('update public.cycle_plans set plan_data = $2::jsonb where id = $1', [s.plan, JSON.stringify([item])])
    await setSlot(item.id, 'failed')
    const { id: slotId } = await slotOf(item.id)
    const replace = (newItem: PlanItemBrief) =>
      replaceSlotSubject({ planId: s.plan, slotId, oldItemId: item.id, newItem, expectedStatus: 'failed', generationId: null, note: 'test' })

    expect(await replace(page('a trancher', { subject_id: undecided }))).toBe('keyword_taken')
    expect(await statusOf(id)).toBe('planned')

    const newItem = page('nouveau', { subject_id: next })
    expect(await replace(newItem)).toBe('replaced')
    expect(await slotOf(newItem.id)).toMatchObject({ status: 'planned', subject_id: next })
    expect(await statusOf(next)).toBe('planned')
    expect(await statusOf(id)).toBe('validated')
  })

  it('une demande du client prend au passage le sujet qui pose la meme question, meme pas encore tranche', async () => {
    const s = await scenario()
    const id = await subject(s.campaign, 'ramonage troyes', { status: 'proposed' })
    const req = await insertRequest(db, STAMP, s.campaign, 'ramonage')

    expect(await placeInCurrentCycle([req], placementDeps())).toMatchObject({ placed: 1 })

    const { rows: [slot] } = await db.query('select subject_id, target_keyword from public.editorial_calendar where campaign_id = $1 and scheduled_date = $2::date', [s.campaign, s.day('bas')])
    expect(slot).toEqual({ subject_id: id, target_keyword: req.keyword })
    expect(await statusOf(id)).toBe('planned')
  })
})

describe('droits', () => {
  it('aucune fonction ne s ouvre aux cles publiques', async () => {
    const { rows } = await db.query(
      `select fn, role
         from unnest(array['public.keyword_subject_follow_slot(uuid)', 'public.editorial_slot_moves_subject()', 'public.generation_publishes_subject()',
                           'public.keyword_cover_subject(uuid, uuid, text, text[])', 'public.install_plan_slots(uuid, jsonb)',
                           'public.swap_plan_item(uuid, uuid, text, jsonb, uuid, text[])',
                           'public.replace_slot_subject(uuid, uuid, text, jsonb, text, uuid, text)']) as fn,
              unnest(array['anon', 'authenticated']) as role
        where has_function_privilege(role, fn, 'EXECUTE')`,
    )
    expect(rows).toEqual([])
  })
})
