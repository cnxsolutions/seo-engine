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
const SITE = randomUUID()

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
  await db.query('delete from public.sites where id = $1', [SITE])
  await db.end()
})

describe('les faits de l’accueil', () => {
  it('disent ce qui manque a un site, et le retrouvent une fois desactive', async () => {
    const facts = async () => (await readHome()).sites.find(({ id }) => id === SITE)
    await db.query("insert into public.sites (id, name, type, url, is_active) values ($1, $2, 'nextjs', $3, true)", [SITE, `Accueil ${STAMP}`, `https://accueil-${STAMP}.test`])
    expect(await facts()).toMatchObject({ access: false, described: false, google: 'missing', read: false })

    await db.query("update public.sites set github_repo = 'cnx/accueil', github_token = 'x', repo_profile = '{}'::jsonb where id = $1", [SITE])
    await db.query("insert into public.google_connections (site_id, google_email, access_token, refresh_token, token_expires_at) values ($1, 'test@accueil.test', 'x', 'x', now())", [SITE])
    // Une page que l'outil a publiee ne dit pas qu'il a lu le site.
    await db.query("insert into public.site_pages (site_id, url, path, origin) values ($1, $2, '/a', 'engine')", [SITE, `https://accueil-${STAMP}.test/a`])
    expect(await facts()).toMatchObject({ access: true, described: true, google: 'unchosen', read: false })

    await db.query("update public.google_connections set gsc_site_url = 'sc-domain:accueil.test', gsc_last_sync_status = 'failed' where site_id = $1", [SITE])
    await db.query("insert into public.site_pages (site_id, url, path, origin) values ($1, $2, '/b', 'crawl')", [SITE, `https://accueil-${STAMP}.test/b`])
    expect(await facts()).toMatchObject({ google: 'failing', read: true })

    // Sur WordPress, le theme habille la page : rien a analyser avant de publier.
    await db.query("update public.sites set type = 'wordpress', repo_profile = null where id = $1", [SITE])
    expect(await facts()).toMatchObject({ access: false, described: true })

    await db.query('update public.sites set is_active = false where id = $1', [SITE])
    expect(await facts()).toBeUndefined()
    expect((await readHome()).disabled).toContainEqual({ id: SITE, name: `Accueil ${STAMP}` })
  })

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

  it('disent ce que demande la fiche Google d’un site actif', async () => {
    const watched = async () => (await readHome()).profiles.find(({ siteId }) => siteId === SITE)
    const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10)
    await db.query('update public.sites set is_active = true where id = $1', [SITE])
    expect(await watched()).toBeUndefined()

    const listing = Date.now().toString()
    const { rows: [{ id: profile }] } = await db.query<{ id: string }>(
      `insert into public.gbp_profiles (site_id, listing, feature, business_name, verified, listed_at, last_synced_at) values ($1, $2, $2, 'Accueil', true, now(), now()) returning id`, [SITE, listing])
    expect(await watched()).toEqual({ siteId: SITE, siteName: `Accueil ${STAMP}`, lowReviews: 0, setbacks: [], post: null })

    // Seule la mauvaise note sans reponse, encore sur la fiche, attend un geste.
    const review = (key: string, rating: number, replied: boolean, seen: string) =>
      db.query(`insert into public.gbp_reviews (profile_id, review_key, rating, replied, first_seen_on, last_seen_on) values ($1, $2, $3, $4, $5, $5)`, [profile, key, rating, replied, seen])
    await review('basse', 2, false, day(-1))
    await review('repondue', 1, true, day(-1))
    await review('bonne', 5, false, day(-1))
    await review('retiree', 1, false, day(9))

    const keyword = async (text: string, tracked: boolean, ranks: [number, number]) => {
      const { rows: [{ id }] } = await db.query<{ id: string }>(`insert into public.local_keywords (profile_id, keyword, keyword_key, tracked) values ($1, $2, $2, $3) returning id`, [profile, text, tracked])
      for (const [index, rank] of ranks.entries()) await db.query(`insert into public.local_rankings (keyword_id, measured_on, outcome, rank, results_read) values ($1, $2, 'found', $3, 50)`, [id, day(index === 0 ? 9 : 2), rank])
    }
    await keyword('plombier', true, [2, 9])
    await keyword('chauffagiste', true, [4, 5])
    await keyword('plus suivi', false, [1, 30])

    const post = (status: string) => db.query(
      `insert into public.gbp_posts (site_id, profile_id, angle, summary, summary_fingerprint, status, cta_action_type) values ($1, $2, 'service', 'texte', $3, $4, 'CALL')`, [SITE, profile, `${status}${STAMP}`, status])
    await post('published')
    await post('generated')
    expect(await watched()).toMatchObject({ lowReviews: 1, setbacks: [{ keyword: 'plombier', from: 2, to: 9 }], post: 'to-read' })

    await db.query('update public.sites set is_active = false where id = $1', [SITE])
    expect(await watched()).toBeUndefined()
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
