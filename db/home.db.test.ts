// ─────────────────────────────────────────────────────────────────────────────
// U2 — l'accueil against the LOCAL Supabase
//
// The reads of lib/home/read.ts on real rows: the pages counted by the database
// under three names of the same table, the pages that wait for an agreement and
// those that leave by themselves, the answer that came after the list was made.
// Two campaigns of the test's own under Plomberie Martin, removed in afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { readHome } from '@/lib/home/read'
import { supabaseCampaignResearchStore as store } from '@/lib/keywords/campaign-store'
import { connect } from '../scripts/db-connect.mjs'
import { MARTIN } from './request-fixtures.db'

const STAMP = Date.now().toString(36)
const MANUAL = randomUUID()
const AUTO = randomUUID()

let db: Client

const campaignOf = async (id: string) => (await readHome()).campaigns.find((campaign) => campaign.id === id)
const waitingAtMartin = async () => (await readHome()).reviews.find(({ siteId }) => siteId === MARTIN)?.pages ?? 0

const slot = (campaign: string, day: string, status: string, kind: 'page' | 'gbp_post' = 'page') =>
  db.query(
    `insert into public.editorial_calendar (campaign_id, scheduled_date, page_type, target_keyword, status, artifact_kind)
     values ($1, $2, $3, $4, $5, $6)`,
    [campaign, day, kind === 'page' ? 'pillar' : null, `accueil ${STAMP}`, status, kind],
  )
const generation = (campaign: string | null, status: string, intent = 'create') =>
  db.query(
    `insert into public.generations (campaign_id, site_id, city, page_type, status, intent, refresh_target_path, title) values ($1, $2, 'Troyes', 'pillar', $3, $4, $5, $6)`,
    [campaign, MARTIN, status, intent, intent === 'refresh' ? '/accueil' : null, `Accueil ${STAMP}`],
  )

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  for (const [id, name, auto] of [[MANUAL, 'A', false], [AUTO, 'B', true]] as const) {
    await db.query(
      `insert into public.campaigns (id, site_id, name, business_type, business_name, keywords, department, communes, page_types, is_active, auto_publish, schedule_time)
       values ($1, $2, $3, 'plombier', 'Plomberie Martin', array['plombier'], 'Aube', array['Troyes'], array['pillar'], false, $4, '08:30')`,
      [id, MARTIN, `Accueil ${name} ${STAMP}`, auto],
    )
  }
})

afterAll(async () => {
  if (!db) return
  await db.query('delete from public.generations where title = $1', [`Accueil ${STAMP}`])
  await db.query('delete from public.campaigns where id = any($1::uuid[])', [[MANUAL, AUTO]])
  await db.end()
})

describe('les faits de l’accueil', () => {
  it('comptent les pages prevues et en cours, sans les posts de la fiche Google', async () => {
    expect(await campaignOf(MANUAL)).toMatchObject({ site: { id: MARTIN }, active: false, research: null, lacking: null, pages: { writing: 0, planned: 0, next: null } })

    await slot(MANUAL, '2099-03-04', 'planned')
    await slot(MANUAL, '2099-03-02', 'planned')
    await slot(MANUAL, '2099-03-01', 'planned', 'gbp_post')
    await slot(MANUAL, '2099-02-28', 'published')
    await slot(MANUAL, '2099-03-01', 'generating')
    expect((await campaignOf(MANUAL))?.pages).toEqual({ writing: 1, planned: 2, next: { day: '2099-03-02', minutes: 510 } })
    expect((await campaignOf(AUTO))?.pages).toEqual({ writing: 0, planned: 0, next: null })
  })

  it('ne donnent a relire que ce qui attend un accord', async () => {
    const before = await waitingAtMartin()
    await generation(MANUAL, 'generated')
    await generation(null, 'generated')
    await generation(AUTO, 'generated')
    await generation(MANUAL, 'generated', 'refresh')
    await generation(MANUAL, 'published')
    expect(await waitingAtMartin()).toBe(before + 2)
  })

  it('disent quand une reponse est arrivee apres le tri', async () => {
    const id = await store.startResearch({ campaignId: MANUAL, siteId: MARTIN, seeds: [], reuse: [], ask: [[`agence ${STAMP}`]] })
    if (!id) throw new Error('une recherche est deja en cours')
    await db.query("update public.keyword_research_runs set status = 'failed', outcome = 'failed', finished_at = now() where campaign_id = $1", [MANUAL])
    expect((await campaignOf(MANUAL))?.lacking).toMatchObject({ state: 'unanswered', seeds: [`agence ${STAMP}`] })

    await db.query("update public.keyword_researches set status = 'built', built_at = now() where id = $1", [id])
    await db.query("update public.keyword_research_runs set status = 'done', outcome = 'ok', finished_at = now() + interval '1 hour' where campaign_id = $1", [MANUAL])
    expect((await campaignOf(MANUAL))?.lacking).toMatchObject({ state: 'late', seeds: [`agence ${STAMP}`] })
  })
})
