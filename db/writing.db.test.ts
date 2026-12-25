// ─────────────────────────────────────────────────────────────────────────────
// U3 — « Lancer l'écriture », pause et reprise, against the LOCAL Supabase
//
// A paused campaign with a plan of before the subjects: six pages nobody chose,
// one of them already late. Launching or resuming must leave nothing of it, and
// only what leaves the machine is stood in for: the model that writes the
// briefs and the referential of the towns.
//
// Each case builds its own campaign under Plomberie Martin (request-fixtures).
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Client } from 'pg'

vi.mock('@/lib/ai/provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ai/provider')>()),
  generateJson: async () => '{"items":[]}',
}))
vi.mock('@/lib/geo/zone-towns', () => ({ zoneTowns: async () => ({ names: ['Troyes'], cities: ['Troyes'] }) }))
vi.mock('@/lib/geo/departments', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/geo/departments')>()),
  resolveCityDepartment: async () => 'Aube',
}))

import { readCampaigns } from '@/lib/home/read'
import { readSubjectsScreen } from '@/lib/home/read-subjects'
import { decideSubjects } from '@/lib/keywords/campaign-store'
import { readSitePeriod } from '@/lib/period'
import { launchWriting, pauseCampaign, resumeCampaign } from '@/lib/scheduler/campaign-writing'
import { listDueEditorialSlots, writingDays } from '@/lib/scheduler/editorial'
import { connect } from '../scripts/db-connect.mjs'
import { MARTIN, cleanUp, scenario, type Scenario } from './request-fixtures.db'

const STAMP = Date.now().toString(36)
const RHYTHM = { schedule_frequency: 'every_2_days', schedule_days: undefined, cycle_duration_days: 14 } as const

let db: Client
const campaigns: string[] = []

/** A paused campaign, its old plan under way, the page « proche » three days late. */
async function paused(): Promise<Scenario> {
  const s = await scenario(db, STAMP, campaigns)
  await db.query('update public.campaigns set schedule_frequency = $2, cycle_duration_days = $3 where id = $1', [
    s.campaign, RHYTHM.schedule_frequency, RHYTHM.cycle_duration_days,
  ])
  await db.query('update public.editorial_calendar set scheduled_date = current_date - 3 where plan_item_id = $1', [s.item('proche')])
  return s
}

/** Each case has its own words: a search belongs to one campaign of a site at most. */
async function subject(campaign: string, words: string, score: number): Promise<string> {
  const keyword = `${words} ${STAMP}`
  const { rows: [row] } = await db.query<{ id: string }>(
    `insert into public.keyword_subjects (campaign_id, site_id, main_keyword, main_keyword_normalized, intent, score, status)
     values ($1, $2, $3, $3, 'transactional', $4, 'proposed') returning id`,
    [campaign, MARTIN, keyword, score],
  )
  await db.query(
    `insert into public.campaign_keywords (campaign_id, site_id, keyword, keyword_normalized, origin, subject_id, status)
     values ($1, $2, $3, $3, 'google_ads', $4, 'kept')`,
    [campaign, MARTIN, keyword, row.id],
  )
  return row.id
}

async function calendar(campaign: string) {
  const { rows } = await db.query<{ subject_id: string | null; day: string; status: string }>(
    `select subject_id, scheduled_date::text as day, status from public.editorial_calendar where campaign_id = $1 order by scheduled_date`,
    [campaign],
  )
  return rows
}
async function stateOf(campaign: string) {
  const { rows: [row] } = await db.query<{ is_active: boolean; current_cycle_id: string | null }>(
    'select is_active, current_cycle_id from public.campaigns where id = $1',
    [campaign],
  )
  return row
}
const planStatus = async (plan: string) => (await db.query<{ status: string }>('select status from public.cycle_plans where id = $1', [plan])).rows[0].status

/** What the scheduler would write of this campaign, today and for the next month. */
async function dueOf(campaign: string, days = 0) {
  const { rows: [{ upto }] } = await db.query<{ upto: string }>("select to_char(current_date + $1::int, 'YYYY-MM-DD') as upto", [days])
  const { slots } = await listDueEditorialSlots(upto, 500)
  return slots.filter((slot) => slot.campaign_id === campaign).map((slot) => slot.subject_id)
}
const screenOf = async (campaign: string) => {
  const listed = (await readCampaigns(MARTIN)).find(({ id }) => id === campaign)
  if (!listed) throw new Error('la campagne n’est pas dans la liste de son site')
  const screen = await readSubjectsScreen(listed, new Date())
  if (!screen) throw new Error('la campagne n’existe plus')
  return screen
}

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
})

afterAll(async () => {
  if (!db) return
  await cleanUp(db, STAMP, campaigns)
  await db.end()
})

describe('lancer l’écriture', () => {
  it('valider deux sujets puis lancer crée deux pages prévues, et rien de l’ancien plan ne reste', async () => {
    const s = await paused()
    const best = await subject(s.campaign, 'chaudiere murale', 80)
    const second = await subject(s.campaign, 'adoucisseur calcaire', 60)
    const undecided = await subject(s.campaign, 'pompe relevage', 90)
    expect(await decideSubjects(s.campaign, [best, second], 'validated')).toHaveLength(2)

    const days = writingDays(RHYTHM, new Date())
    expect(await launchWriting(s.campaign)).toEqual({ kind: 'launched', pages: 2 })

    expect(await calendar(s.campaign)).toEqual([
      { subject_id: best, day: days[0], status: 'planned' },
      { subject_id: second, day: days[1], status: 'planned' },
    ])
    const { is_active, current_cycle_id } = await stateOf(s.campaign)
    expect(is_active).toBe(true)
    expect(current_cycle_id).not.toBe(s.plan)
    expect(await planStatus(s.plan)).toBe('completed')
    expect(await dueOf(s.campaign)).toEqual([])
    expect((await dueOf(s.campaign, 30)).sort()).toEqual([best, second].sort())

    const screen = await screenOf(s.campaign)
    expect(screen.upcoming).toMatchObject([
      { keyword: `chaudiere murale ${STAMP}`, day: days[0], state: 'planned', fromClient: false, brief: { path: expect.stringMatching(/^\/./) } },
      { keyword: `adoucisseur calcaire ${STAMP}`, day: days[1], state: 'planned' },
    ])
    expect(screen.subjects.map(({ id, status }) => [id, status])).toEqual([[undecided, 'proposed'], [best, 'planned'], [second, 'planned']])
    expect(screen.planFull).toBe(false)
  })

  it('sans sujet choisi, rien ne change', async () => {
    const s = await paused()
    await subject(s.campaign, 'vanne arret', 90)
    expect(await launchWriting(s.campaign)).toEqual({ kind: 'no_subject' })
    expect(await calendar(s.campaign)).toHaveLength(6)
    expect(await stateOf(s.campaign)).toEqual({ is_active: false, current_cycle_id: s.plan })
  })
})

describe('pause et reprise', () => {
  it('reprendre avec des sujets choisis ne garde aucune page de l’ancien plan', async () => {
    const s = await paused()
    const chosen = await subject(s.campaign, 'radiateur bloque', 80)
    await decideSubjects(s.campaign, [chosen], 'validated')

    expect(await resumeCampaign(s.campaign)).toEqual({ kind: 'resumed', pages: 1 })
    expect((await calendar(s.campaign)).map((slot) => slot.subject_id)).toEqual([chosen])
    expect((await stateOf(s.campaign)).is_active).toBe(true)
    expect(await dueOf(s.campaign)).toEqual([])
  })

  it('reprendre sans sujet choisi rend une campagne active au calendrier vide', async () => {
    const s = await paused()
    expect(await resumeCampaign(s.campaign)).toEqual({ kind: 'resumed', pages: 0 })
    expect(await calendar(s.campaign)).toEqual([])
    expect(await stateOf(s.campaign)).toEqual({ is_active: true, current_cycle_id: null })
    expect(await planStatus(s.plan)).toBe('cancelled')
    expect(await dueOf(s.campaign, 30)).toEqual([])
  })

  it('en pause, ni le planificateur ni l’écran ne comptent les pages que personne n’a choisies', async () => {
    const s = await paused()
    const periodPages = async () => (await readSitePeriod(MARTIN, { activeOnly: true }))?.planned ?? 0

    await db.query('update public.campaigns set is_active = true where id = $1', [s.campaign])
    expect(await dueOf(s.campaign)).toHaveLength(1)
    expect((await screenOf(s.campaign)).upcoming).toHaveLength(6)
    const counted = await periodPages()

    expect(await pauseCampaign(s.campaign)).toBe(true)
    expect(await dueOf(s.campaign, 30)).toEqual([])
    expect((await screenOf(s.campaign)).upcoming).toEqual([])
    expect(await periodPages()).toBeLessThan(counted)
    expect(await calendar(s.campaign)).toHaveLength(6)
  })

  it('les campagnes d’un site sont les siennes', async () => {
    const s = await paused()
    const listed = await readCampaigns(MARTIN)
    expect(listed.map(({ id }) => id)).toContain(s.campaign)
    expect(new Set(listed.map(({ site }) => site?.id))).toEqual(new Set([MARTIN]))
    expect((await readCampaigns(null)).length).toBeGreaterThan(listed.length)
  })
})
