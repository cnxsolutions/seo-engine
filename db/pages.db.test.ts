// ─────────────────────────────────────────────────────────────────────────────
// U4 — l'écran « Pages », contre le Supabase LOCAL
//
// Ce que la base seule peut prouver : les projections `page_payload->…` avec
// alias (une faute de syntaxe y coûte un 400 de PostgREST), et les deux gestes
// sur une page prévue, avec le sujet que le déclencheur de la 047 fait suivre.
//
// Chaque cas a sa campagne, sous Plomberie Martin (request-fixtures) ; les pages
// écrites ici sont retirées en afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { Client } from 'pg'
import { cancelPlannedPage, movePlannedPage } from '@/lib/pages/planned'
import { readPagesFacts, readPageText } from '@/lib/pages/read'
import { sitePages } from '@/lib/pages/state'
import { connect } from '../scripts/db-connect.mjs'
import { MARTIN, cleanUp, scenario, type Scenario } from './request-fixtures.db'

const STAMP = Date.now().toString(36)
const WITH_RESEARCH = randomUUID()
const WITHOUT_RESEARCH = randomUUID()
const REFUSED = randomUUID()
const READ_AT = '2026-12-10T08:47:00.000Z'
const SITE = { id: MARTIN, type: 'wordpress', auto_promote: false } as const

const PAYLOAD = {
  title: 'Plombier à Troyes',
  slug: 'plombier-troyes',
  metaDescription: 'Dépannage le jour même.',
  htmlContent: '<h1>Plombier à Troyes</h1><p>Nous passons <strong>le jour même</strong>.</p>',
  searchResearch: {
    query: 'plombier Troyes',
    readAt: READ_AT,
    google: { engine: 'google', fetchedAt: READ_AT, questions: ['Combien coûte un plombier ?'], relatedSearches: [], topResults: [] },
    bing: null,
    competitors: [{ url: 'https://concurrent.test/plombier', position: 1, words: 1200 }],
    medianWordCount: 1200,
    questions: [
      { text: 'Combien coûte un plombier ?', engine: 'google' },
      { text: 'Intervenez-vous le dimanche ?', engine: 'google' },
      { text: 'Faut-il couper l’eau ?', engine: 'google' },
    ],
    relatedSearches: ['plombier pas cher troyes'],
    suggestions: ['plombier troyes urgence'],
    vocabulary: ['dépannage'],
    failures: [{ source: 'bing', cause: 'Quota de recherches épuisé.' }],
  },
  coverageCheck: {
    applies: true,
    mode: 'observe',
    total: 3,
    covered: 2,
    skipped: 0,
    missing: 1,
    meetsThreshold: true,
    questions: [
      { question: 'Combien coûte un plombier ?', engine: 'google', status: 'covered', heading: 'Nos tarifs', declared: true },
      { question: 'Intervenez-vous le dimanche ?', engine: 'google', status: 'covered', heading: 'Le dimanche aussi', declared: true },
      { question: 'Faut-il couper l’eau ?', engine: 'google', status: 'missing', cause: 'not-declared', heading: null },
    ],
  },
}

let db: Client
const campaigns: string[] = []

/** The page « proche » of a plan of its own, on a subject the operator chose. Each case has its own words: a search belongs to one campaign of a site at most. */
async function planned(words: string): Promise<Scenario & { slot: string; subject: string }> {
  const s = await scenario(db, STAMP, campaigns)
  const keyword = `${words} ${STAMP}`
  const { rows: [subject] } = await db.query<{ id: string }>(
    `insert into public.keyword_subjects (campaign_id, site_id, main_keyword, main_keyword_normalized, intent, score, status)
     values ($1, $2, $3, $3, 'transactional', 80, 'validated') returning id`,
    [s.campaign, MARTIN, keyword],
  )
  const { rows: [slot] } = await db.query<{ id: string }>(
    'update public.editorial_calendar set subject_id = $2 where plan_item_id = $1 returning id', [s.item('proche'), subject.id],
  )
  return { ...s, slot: slot.id, subject: subject.id }
}

async function slotOf(id: string) {
  const { rows: [row] } = await db.query<{ status: string; day: string; error_message: string | null }>(
    'select status, scheduled_date::text as day, error_message from public.editorial_calendar where id = $1', [id],
  )
  return row
}
const subjectStatus = async (id: string) =>
  (await db.query<{ status: string }>('select status from public.keyword_subjects where id = $1', [id])).rows[0].status

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  await db.query(
    `insert into public.generations (id, site_id, city, title, slug, status, refusal_kind, error_message, page_payload, created_at)
     values ($1, $4, 'Troyes', 'Avec fiche', 'avec-fiche', 'generated', null, null, $5, now()),
            ($2, $4, 'Troyes', 'Sans fiche', 'sans-fiche', 'published', null, null, '{"title":"Sans fiche","slug":"sans-fiche","htmlContent":"<p>Bonjour.</p>"}'::jsonb, now()),
            ($3, $4, 'Troyes', 'Refusée', 'refusee', 'rejected', 'duplicat', 'Trop proche de /plombier.', null, now())`,
    [WITH_RESEARCH, WITHOUT_RESEARCH, REFUSED, MARTIN, JSON.stringify(PAYLOAD)],
  )
  await db.query(
    `insert into public.page_indexing (site_id, url, url_key, generation_id, state) values ($1, $2, $2, $3, 'indexed')`,
    [MARTIN, `https://martin.test/sans-fiche-${STAMP}`, WITHOUT_RESEARCH],
  )
})

afterAll(async () => {
  if (!db) return
  await db.query('delete from public.page_indexing where generation_id = $1', [WITHOUT_RESEARCH])
  await db.query('delete from public.generations where id = any($1::uuid[])', [[WITH_RESEARCH, WITHOUT_RESEARCH, REFUSED]])
  await cleanUp(db, STAMP, campaigns)
  await db.end()
})

describe('la liste', () => {
  it('dit ce qui est écrit, si le texte est gardé et ce que Google en sait, sans jamais charger le texte', async () => {
    const { written } = await readPagesFacts(SITE)
    const of = (id: string) => written.find((attempt) => attempt.id === id)
    expect(of(WITH_RESEARCH)).toMatchObject({ status: 'generated', stored: true, indexed: null, rewrite: false })
    expect(of(WITHOUT_RESEARCH)).toMatchObject({ status: 'published', stored: true, indexed: 'indexed' })
    expect(of(REFUSED)).toMatchObject({ status: 'rejected', refusalKind: 'duplicat', stored: false })
    expect(JSON.stringify(written)).not.toContain('<h1>')
  })

  it('une page prévue porte le titre, l’adresse et le plan de son jour', async () => {
    const s = await planned('mitigeur thermostatique')
    await db.query('update public.campaigns set is_active = true where id = $1', [s.campaign])
    const pages = sitePages(await readPagesFacts(SITE), new Date())
    expect(pages.find(({ slotId }) => slotId === s.slot)).toMatchObject({
      state: 'planned', day: s.day('proche'), title: 'wc bouche troyes', path: `/wc-bouche-troyes-${STAMP}`, gestures: ['move', 'cancel'],
    })
  })
})

describe('le texte d’une page', () => {
  it('se lit avec sa recherche, mise en forme', async () => {
    const text = await readPageText(WITH_RESEARCH)
    expect(text).toMatchObject({ title: 'Plombier à Troyes', description: 'Dépannage le jour même.', close: [] })
    expect(text?.blocks.map(({ kind }) => kind)).toEqual(['heading', 'paragraph'])
    expect(text?.research.sheet?.query).toBe('plombier Troyes')
    expect(text?.research.sheet?.engines).toEqual([
      { engine: 'google', fetchedAt: READ_AT, cause: null },
      { engine: 'bing', fetchedAt: null, cause: 'Quota de recherches épuisé.' },
    ])
    expect(text?.research.sheet?.medianWordCount).toBe(1200)
    expect(text?.research.coverage?.covered).toBe(2)
    expect(text?.research.coverage?.questions.map(({ status }) => status)).toEqual(['covered', 'covered', 'missing'])
  })

  it('une page écrite avant la fiche se lit sans recherche ; sans texte gardé, ou inconnue, elle ne se lit pas', async () => {
    expect((await readPageText(WITHOUT_RESEARCH))?.research).toEqual({ sheet: null, coverage: null })
    expect(await readPageText(REFUSED)).toBeNull()
    expect(await readPageText(randomUUID())).toBeNull()
  })
})

describe('une page prévue', () => {
  it('change de date, et de rien d’autre', async () => {
    const s = await planned('siphon douche')
    expect(await movePlannedPage(s.slot, s.day('tard'))).toBe('moved')
    expect(await slotOf(s.slot)).toEqual({ status: 'planned', day: s.day('tard'), error_message: null })
    expect(await subjectStatus(s.subject)).toBe('planned')
    expect(await movePlannedPage(randomUUID(), s.day('tard'))).toBe('not_found')
  })

  it('annulée, elle quitte le calendrier et sa recherche rejoint celles qui sont écartées', async () => {
    const s = await planned('joint silicone')
    expect(await cancelPlannedPage(s.slot)).toBe('cancelled')
    expect((await slotOf(s.slot)).status).toBe('skipped')
    expect(await subjectStatus(s.subject)).toBe('discarded')
    expect((await readPagesFacts(SITE)).slots.map(({ id }) => id)).not.toContain(s.slot)
    expect(await cancelPlannedPage(s.slot)).toBe('not_planned')
  })

  it('que le planificateur a prise ne se déplace plus et ne s’annule plus', async () => {
    const s = await planned('purge radiateur')
    await db.query("update public.editorial_calendar set status = 'generating' where id = $1", [s.slot])
    expect(await movePlannedPage(s.slot, s.day('tard'))).toBe('not_planned')
    expect(await cancelPlannedPage(s.slot)).toBe('not_planned')
    expect(await slotOf(s.slot)).toMatchObject({ status: 'generating', day: s.day('proche') })
  })

  it('demandée par un client, elle ne s’annule pas ici', async () => {
    const s = await planned('chauffe eau')
    await db.query(
      `update public.cycle_plans set plan_data = (
         select jsonb_agg(case when item->>'id' = $2 then item || jsonb_build_object('client_request_id', $3::text) else item end)
           from jsonb_array_elements(plan_data) item) where id = $1`,
      [s.plan, s.item('proche'), randomUUID()],
    )
    expect(await cancelPlannedPage(s.slot)).toBe('from_client')
    expect((await slotOf(s.slot)).status).toBe('planned')
  })

  it('pendant le tri d’une recherche, l’annulation est refusée et la page garde sa date', async () => {
    const s = await planned('robinet exterieur')
    await db.query("insert into public.keyword_researches (campaign_id, site_id, status, building_at) values ($1, $2, 'building', now())", [s.campaign, MARTIN])
    expect(await cancelPlannedPage(s.slot)).toBe('busy')
    expect(await slotOf(s.slot)).toEqual({ status: 'planned', day: s.day('proche'), error_message: null })
    expect(await subjectStatus(s.subject)).toBe('planned')
  })
})
