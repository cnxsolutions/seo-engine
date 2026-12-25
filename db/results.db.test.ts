// ─────────────────────────────────────────────────────────────────────────────
// U5 — l'écran « Résultats », contre le Supabase LOCAL
//
// Ce que la base seule peut prouver : les lectures partent bien du site et de lui
// seul, une page que le site garde pour lui ne se juge pas, les totaux suivent
// les jours que Google a mesurés, et ce qu'il sait d'une page revient à sa page.
//
// Ses propres sites, retirés en afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { readResultsFacts } from '@/lib/results/read'
import { countResults, pageResults } from '@/lib/results/state'
import { connect } from '../scripts/db-connect.mjs'

const STAMP = Date.now().toString(36)
const NOW = new Date('2026-12-25T20:00:00Z')
const LAST_DATA = '2026-12-22'

let db: Client
let site: string
let neighbour: string
let campaign: string

const one = async (sql: string, values: unknown[]): Promise<string> => (await db.query<{ id: string }>(sql, values)).rows[0].id

const newSite = (name: string) =>
  one(`insert into public.sites (name, url, type) values ($1, $2, 'wordpress') returning id`, [`${name} ${STAMP}`, `https://${name}-${STAMP}.test`])

const address = (path: string) => `https://resultats-${STAMP}.test/${path}`

const page = (path: string, publishedAt: string, visible: boolean | null, status = 'published') =>
  one(
    `insert into public.generations (campaign_id, site_id, city, status, title, published_url, published_at, focus_keyword, publish_live)
     values ($1, $2, 'Troyes', $3, $4, $5, $6, 'debouchage evier', $7) returning id`,
    [campaign, site, status, path, address(path), publishedAt, visible],
  )

const shown = (owner: string, date: string, path: string, impressions: number, clicks = 0) =>
  db.query(
    `insert into public.gsc_performance (site_id, date, page_url, query, impressions, clicks, position)
     values ($1, $2, $3, 'debouchage evier', $4, $5, 12)`,
    [owner, date, address(path), impressions, clicks],
  )

const known = (path: string, state: string, generation: string | null) =>
  db.query(
    `insert into public.page_indexing (site_id, url, url_key, generation_id, state) values ($1, $2, $3, $4, $5)`,
    [site, address(path), `resultats-${STAMP}.test/${path}`, generation, state],
  )

const facts = (id: string) => readResultsFacts({ id, name: `Resultats ${STAMP}`, url: address('') }, NOW)

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  site = await newSite('resultats')
  neighbour = await newSite('voisin')
  campaign = await one(
    `insert into public.campaigns (site_id, name, is_active, keywords, business_type, business_name)
     values ($1, $2, false, '{}', 'Plombier', 'Test') returning id`,
    [site, `resultats ${STAMP}`],
  )
})

afterAll(async () => {
  if (!db) return
  const sites = [[site, neighbour]]
  for (const table of ['page_indexing', 'gsc_performance', 'google_connections', 'generations', 'campaigns']) {
    await db.query(`delete from public.${table} where site_id = any($1)`, sites)
  }
  await db.query('delete from public.sites where id = any($1)', sites)
  await db.end()
})

describe('ce que « Résultats » lit', () => {
  it('ne rend aucun chiffre tant que Google n’a rien mesuré, sans confondre avec zéro', async () => {
    expect(await facts(neighbour)).toMatchObject({ connection: 'none', lastDataDate: null, pages: [], notVisible: 0 })
  })

  it('dit quand le site reste à choisir dans Search Console', async () => {
    await db.query(
      `insert into public.google_connections (site_id, google_email, access_token, refresh_token, token_expires_at) values ($1, 'test@exemple.test', 'x', 'x', now())`,
      [neighbour],
    )
    expect((await facts(neighbour)).connection).toBe('no_property')
  })

  it('suit les pages visibles du site, avec ce que Google sait de chacune', async () => {
    const near = await page('proche', '2026-11-10T08:00:00Z', true)
    const before = await page('avant-la-colonne', '2026-11-01T08:00:00Z', null)
    await page('gardee', '2026-11-10T08:00:00Z', false)
    await page('refusee', '2026-11-10T08:00:00Z', null, 'rejected')
    await page('trop-ancienne', '2026-01-10T08:00:00Z', true)

    // Four weeks of data end on the last day Google reported: 25 November counts, 24 does not.
    await shown(site, '2026-11-24', 'proche', 1000, 50)
    await shown(site, '2026-11-25', 'proche', 40, 1)
    await shown(site, LAST_DATA, 'accueil', 60, 2)
    await shown(neighbour, LAST_DATA, 'proche', 7000, 700)

    await known('proche', 'indexed', near)
    await known('avant-la-colonne', 'blocked', before)
    await known('accueil', 'indexed', null)

    const read = await facts(site)
    expect(read.lastDataDate).toBe(LAST_DATA)
    expect(read.totals).toEqual({ impressions: 100, clicks: 3 })
    expect(read.notVisible).toBe(1)
    expect(read.states).toMatchObject({ indexed: 2, blocked: 1, unchecked: 0 })
    expect(read.pages.map(({ generationId }) => generationId).sort()).toEqual([near, before].sort())
    expect(read.known.get(near)?.state).toBe('indexed')

    const results = pageResults(read, NOW)
    expect(results.map(({ page: { generationId }, group }) => [generationId, group])).toEqual([[before, 'act'], [near, 'act']])
    expect(results[1].page).toMatchObject({ verdict: 'striking_distance', impressions: 1040, clicks: 51 })
    expect(countResults(results)['a-reprendre']).toBe(2)
  })
})
