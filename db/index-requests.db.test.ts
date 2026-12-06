// ─────────────────────────────────────────────────────────────────────────────
// L10 — « Demander l'indexation » against the LOCAL Supabase (migration 029)
//
// The store's queries, on real rows: which pages come out as candidates and
// in what order, the daily count, the quota pause, and the session switch that
// stops everything. One fictitious site under a unique stamp, removed in
// afterAll (cascade); the session row is put back as it was. RLS on the new
// table is checked with every other table by db/rls.db.test.ts.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { connect } from '../scripts/db-connect.mjs'
import { supabaseIndexRequestStore as store } from '@/lib/indexing/request-store'

const STAMP = Date.now().toString(36)
const HOST = `idx-${STAMP}.test`
const NOW = new Date()
const link = (slug: string) => `https://search.google.com/search-console/inspect?resource_id=sc-domain:${HOST}&id=${slug}`
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString()

let db: Client
let siteId = ''
let previousSession: { status: string; detail: string | null; changed_at: string } | null = null

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  const session = await db.query<{ status: string; detail: string | null; changed_at: string }>(
    'select status, detail, changed_at::text from public.index_request_session where id',
  )
  previousSession = session.rows[0] ?? null

  const site = await db.query<{ id: string }>(
    `insert into public.sites (name, type, url, is_active) values ($1, 'wordpress', $2, true) returning id`,
    [`Indexation ${STAMP}`, `https://${HOST}/`],
  )
  siteId = site.rows[0].id
  await db.query(
    `insert into public.google_connections (site_id, google_email, access_token, refresh_token, token_expires_at, gsc_site_url)
     values ($1, 'proprietaire@example.test', 'a', 'r', now() + interval '1 hour', $2)`,
    [siteId, `sc-domain:${HOST}`],
  )

  const rows: Array<[slug: string, state: string, priority: number, link: string | null, next: string | null]> = [
    ['crawl-due', 'not_discovered', 1, link('crawl-due'), null],
    ['engine-due', 'not_discovered', 0, link('engine-due'), days(-1)],
    ['resting', 'not_discovered', 1, link('resting'), days(3)],
    ['no-link', 'not_discovered', 1, null, null],
    ['judged', 'crawled_not_indexed', 1, link('judged'), null],
    ['indexed', 'indexed', 0, link('indexed'), null],
  ]
  for (const [slug, state, priority, inspection, next] of rows) {
    await db.query(
      `insert into public.page_indexing (site_id, url, url_key, priority, state, inspection_link, next_index_request_at)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [siteId, `https://${HOST}/${slug}/`, `${HOST}/${slug}`, priority, state, inspection, next],
    )
  }
})

afterAll(async () => {
  if (!db) return
  if (siteId) await db.query('delete from public.sites where id = $1', [siteId])
  if (previousSession) {
    await db.query(
      'update public.index_request_session set status = $1, detail = $2, changed_at = $3 where id',
      [previousSession.status, previousSession.detail, previousSession.changed_at],
    )
  }
  await db.end()
})

describe('Demander l indexation — migration 029 et ses requetes', () => {
  it('candidates : jamais explorees, inspectees, hors repos ; celles du moteur d abord', async () => {
    const pages = await store.listCandidates(siteId, NOW, 10)

    expect(pages.map((page) => page.url)).toEqual([`https://${HOST}/engine-due/`, `https://${HOST}/crawl-due/`])
    expect(pages[0].inspection_link).toBe(link('engine-due'))
  })

  it('une demande reussie se compte dans la journee et met la page au repos', async () => {
    const [first] = await store.listCandidates(siteId, NOW, 1)
    await store.savePage(first.id, {
      index_request_outcome: 'requested',
      index_requested_at: NOW.toISOString(),
      next_index_request_at: days(14),
    })

    const since = await store.requestedSince(siteId, new Date(NOW.getTime() - 2 * 86_400_000))
    expect(since).toHaveLength(1)
    expect(new Date(since[0]).getTime()).toBe(NOW.getTime())
    expect((await store.listCandidates(siteId, NOW, 10)).map((page) => page.url)).toEqual([`https://${HOST}/crawl-due/`])
  })

  it('refuse une issue inconnue sur la page', async () => {
    await expect(
      db.query(`update public.page_indexing set index_request_outcome = 'quota' where site_id = $1`, [siteId]),
    ).rejects.toThrow(/page_indexing_request_outcome_check/)
  })

  it('le quota met le site en pause', async () => {
    const until = new Date(NOW.getTime() + 24 * 3_600_000)
    await store.pauseSite(siteId, until)

    const site = (await store.listSites()).find((candidate) => candidate.siteId === siteId)
    expect(site).toMatchObject({ property: `sc-domain:${HOST}` })
    expect(new Date(site?.pausedUntil ?? 0).getTime()).toBe(until.getTime())
  })

  it('une session bloquee se lit telle quelle, une seule ligne', async () => {
    await store.blockSession('challenge', 'captcha', NOW)

    expect(await store.session()).toMatchObject({ status: 'challenge', detail: 'captcha' })
    const { rows } = await db.query('select count(*)::int as n from public.index_request_session')
    expect(rows[0].n).toBe(1)
    await expect(db.query(`insert into public.index_request_session (id) values (false)`)).rejects.toThrow()
  })

  it('« Reprendre » remet la session en service et efface la cause', async () => {
    await store.blockSession('login_required', 'Google demande de se reconnecter.', NOW)
    await store.resumeSession(new Date(NOW.getTime() + 60_000))

    expect(await store.session()).toMatchObject({ status: 'ok', detail: null })
  })
})
