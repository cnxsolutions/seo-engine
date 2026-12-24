// ─────────────────────────────────────────────────────────────────────────────
// M6 — what each subject brought, against the LOCAL Supabase (migration 048):
// one address on both sides, a page that keeps the subject it was born from,
// the searches that belong to it, the before / after, the monthly refresh.
//
// Its own site, so that « the last day Search Console reports » is this test's.
// Everything is deleted in afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import type { Client } from 'pg'
import { normalizePageUrl } from '@/lib/google/performance'
import { publishedSubjectPages, readMethodReport, searchesOfPages, supabaseCampaignResearchStore } from '@/lib/keywords/campaign-store'
import { readCampaignResults } from '@/lib/keywords/results'
import { connect } from '../scripts/db-connect.mjs'

const STAMP = Date.now().toString(36)
const PUBLISHED = '2026-09-01T08:00:00Z'

let db: Client
let site: string
let campaign: string

const one = async (sql: string, values: unknown[]): Promise<string> => (await db.query<{ id: string }>(sql, values)).rows[0].id

const newCampaign = (name: string, active: boolean) =>
  one(
    `insert into public.campaigns (site_id, name, is_active, keywords, business_type, business_name)
     values ($1, $2, $3, '{}', 'Plombier', 'Test') returning id`,
    [site, `${name} ${STAMP}`, active],
  )

const subject = (keyword: string) =>
  one(
    `insert into public.keyword_subjects (campaign_id, site_id, main_keyword, main_keyword_normalized, intent, status)
     values ($1, $2, $3, $3, 'transactional', 'validated') returning id`,
    [campaign, site, `${keyword} ${STAMP}`],
  )

const page = (status: string, url: string | null) =>
  one(
    `insert into public.generations (campaign_id, site_id, city, status, published_url, published_at, focus_keyword)
     values ($1, $2, 'Troyes', $3, $4, $5, 'debouchage evier') returning id`,
    [campaign, site, status, url, url && PUBLISHED],
  )

/** The slot of a subject, once the run has opened its page (lib/scheduler/cron.ts). */
async function write(subjectId: string, pageId: string): Promise<string> {
  const slot = await one(
    `insert into public.editorial_calendar (campaign_id, scheduled_date, page_type, target_keyword, status, subject_id)
     values ($1, '2026-09-01', 'child', $2, 'generating', $3) returning id`,
    [campaign, STAMP, subjectId],
  )
  await db.query('update public.editorial_calendar set generation_id = $2 where id = $1', [slot, pageId])
  return slot
}

const search = (date: string, url: string, impressions: number, clicks = 0) =>
  db.query(
    `insert into public.gsc_performance (site_id, date, page_url, query, impressions, clicks, position)
     values ($1, $2, $3, 'debouchage evier', $4, $5, 12)`,
    [site, date, url, impressions, clicks],
  )

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  site = await one(`insert into public.sites (name, url, type) values ($1, $2, 'wordpress') returning id`, [`Site ${STAMP}`, `https://${STAMP}.test`])
  campaign = await newCampaign('resultats', true)
})

afterAll(async () => {
  if (!db) return
  await db.query('delete from public.editorial_calendar where campaign_id in (select id from public.campaigns where site_id = $1)', [site])
  await db.query('delete from public.generations where site_id = $1', [site])
  await db.query('delete from public.campaigns where site_id = $1', [site])
  await db.query('delete from public.gsc_performance where site_id = $1', [site])
  await db.query('delete from public.sites where id = $1', [site])
  await db.end()
})

describe('une adresse', () => {
  it('se lit comme dans le code, quelle que soit son ecriture', async () => {
    const urls = [
      'https://www.taxi.fr/troyes/', 'http://taxi.fr/troyes', 'HTTPS://Taxi.fr/Troyes/?utm=1#haut', ' https://taxi.fr/ ', 'taxi.fr', 'https://www.taxi.fr//', '',
    ]
    const { rows } = await db.query<{ url: string; key: string }>('select url, public.page_address_key(url) as key from unnest($1::text[]) as url', [urls])
    expect(rows.map((row) => row.key)).toEqual(urls.map(normalizePageUrl))
  })
})

describe('les pages nees d un sujet', () => {
  it('gardent leur sujet, se mesurent depuis leur publication, et se comparent aux autres au meme age', async () => {
    const before = await readMethodReport()

    const [asked, refused] = [await subject('debouchage'), await subject('chaudiere')]
    const online = await page('published', `https://${STAMP}.test/debouchage/`)
    const rejected = await page('rejected', null)
    const older = await page('published', `https://${STAMP}.test/ancienne`)
    await page('pending', null)
    await write(asked, online)
    const slot = await write(refused, rejected)
    // The refused page's slot goes to another subject: the refusal still counts for this one.
    await db.query('update public.editorial_calendar set generation_id = null, subject_id = null where id = $1', [slot])

    await search('2026-08-31', `https://www.${STAMP}.test/debouchage`, 500, 50)
    await search('2026-09-01', `https://www.${STAMP}.test/debouchage`, 10, 1)
    await search('2026-09-30', `http://${STAMP}.test/debouchage/?utm=1`, 5)
    await search('2026-10-01', `https://${STAMP}.test/debouchage/`, 100, 9)
    await search('2026-11-05', `https://${STAMP}.test/`, 7)

    const pages = await publishedSubjectPages(campaign, 60)
    expect(pages.map(({ id, subject_id }) => ({ id, subject_id }))).toEqual([{ id: online, subject_id: asked }])

    const searches = await searchesOfPages([online, older])
    expect(searches.get(online)?.map((row) => row.date).sort()).toEqual(['2026-09-01', '2026-09-30', '2026-10-01'])
    expect(searches.has(older)).toBe(false)

    const { lastDataDate, results } = await readCampaignResults(
      { id: campaign, site_id: site, site: { name: `Site ${STAMP}`, url: `https://${STAMP}.test` } }, new Date('2026-11-07T10:00:00Z'))
    expect(lastDataDate).toBe('2026-11-05')
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ subjectId: asked, interpretation: { label: 'À renforcer' } })
    expect(results[0].months.map((month) => [month.state, month.impressions])).toEqual([['done', 15], ['done', 100], ['running', 0]])

    const after = await readMethodReport()
    const added = (method: 'before' | 'after') =>
      Object.fromEntries(Object.entries(after[method]).filter(([key]) => key !== 'from_subject')
        .map(([key, value]) => [key, value - before[method][key as keyof typeof before.after]]))
    expect(added('after')).toEqual({ written: 2, published: 1, refused: 1, failed: 0, measured: 1, shown: 1, impressions: 15, clicks: 1 })
    expect(added('before')).toEqual({ written: 1, published: 1, refused: 0, failed: 0, measured: 1, shown: 0, impressions: 0, clicks: 0 })
  })
})

describe('la relecture mensuelle (MES-3)', () => {
  it('prend les campagnes actives dont la derniere recherche a plus d un mois, la plus ancienne d abord', async () => {
    const research = (id: string, on: string) =>
      db.query(`insert into public.keyword_researches (campaign_id, site_id, status, requested_at) values ($1, $2, 'built', $3)`, [id, site, on])
    const [recent, old, oldest, stopped, never] = await Promise.all([
      newCampaign('recente', true), newCampaign('vieille', true), newCampaign('plus vieille', true), newCampaign('arretee', false), newCampaign('jamais', true),
    ])
    await research(recent, '2026-01-01')
    await research(recent, '2026-05-20')
    await research(old, '2026-03-01')
    await research(oldest, '2026-02-01')
    await research(stopped, '2026-02-01')

    const due = (await supabaseCampaignResearchStore.campaignsToRefresh(new Date('2026-05-01T00:00:00Z')))
      .filter((id) => [recent, old, oldest, stopped, never].includes(id))
    expect(due).toEqual([oldest, old])
  })
})

describe('droits', () => {
  it('rien ne s ouvre aux cles publiques', async () => {
    const { rows: functions } = await db.query(
      `select fn, role
         from unnest(array['public.page_address_key(text)', 'public.generation_keeps_subject()', 'public.page_method_report()']) as fn,
              unnest(array['anon', 'authenticated']) as role
        where has_function_privilege(role, fn, 'EXECUTE')`,
    )
    expect(functions).toEqual([])

    const apiUrl = inject('supabaseApiUrl')
    const anonKey = inject('supabaseAnonKey')
    for (const view of ['engine_published_pages', 'engine_page_searches']) {
      const response = await fetch(`${apiUrl}/rest/v1/${view}?select=*&limit=1`, { headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` } })
      expect({ view, refused: !response.ok }).toEqual({ view, refused: true })
    }
  })
})
