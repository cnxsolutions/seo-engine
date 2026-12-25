// ─────────────────────────────────────────────────────────────────────────────
// M3 — le planificateur Google Ads against the LOCAL Supabase (migration 041)
//
// The store's queries on real rows: a run claimed once only, a run cut by a
// restart asked again once, volumes upserted then read back, and the rights:
// nothing for the public keys. Every row carries a unique stamp and is removed
// in afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { connect } from '../scripts/db-connect.mjs'
import {
  STALE_RUN_DETAIL,
  countPendingRuns,
  getKeywordRun,
  pendingRunIds,
  readKeywordMetrics,
  supabaseKeywordResearchStore as store,
} from '@/lib/keywords/store'
import type { KeywordMetrics } from '@/src/core/domain/keywords/planner'

const STAMP = Date.now().toString(36)
const NOW = new Date()
const runIds: string[] = []

let db: Client

function idea(keyword: string, volumeLow: number): KeywordMetrics {
  return {
    keyword, volumeLow, volumeHigh: volumeLow * 10, trend3m: 12.5, trendYoy: -3,
    competition: 'low', competitionIndex: 8, bidLow: 0.91, bidHigh: 3.4,
  }
}

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
})

afterAll(async () => {
  if (!db) return
  await db.query('delete from public.keyword_research_runs where id = any($1::uuid[])', [runIds])
  await db.query("delete from public.keyword_metrics where keyword_normalized like $1", [`%${STAMP}%`])
  await db.end()
})

describe('planificateur Google Ads — migration 041 et ses requetes', () => {
  it('une recherche en attente n est reclamee qu une fois, meme par deux passages a la fois', async () => {
    const queued = await store.enqueue({ campaignId: null, seeds: [`couvreur ${STAMP}`] })
    runIds.push(queued.id)
    // The oldest of the queue, whatever else the local base holds.
    await db.query("update public.keyword_research_runs set requested_at = '2000-01-01' where id = $1", [queued.id])
    expect(queued).toMatchObject({ status: 'pending', keywords: [], started_at: null })
    expect(await countPendingRuns()).toBeGreaterThanOrEqual(1)

    const claims = await Promise.all([store.claimNext(NOW), store.claimNext(NOW)])

    expect(claims.filter((claim) => claim?.id === queued.id)).toHaveLength(1)
    expect((await getKeywordRun(queued.id))?.status).toBe('running')
    expect(await store.startedSince(new Date(NOW.getTime() - 60_000))).toContain(
      (await getKeywordRun(queued.id))?.started_at
    )
  })

  it('les volumes s ecrivent, se relisent et se mettent a jour au lieu de se doubler', async () => {
    const keyword = `toiture ${STAMP}`
    await store.saveMetrics([idea(keyword, 100), idea(`Toiture  ${STAMP}`, 999)], NOW)
    await store.saveMetrics([idea(keyword, 1000)], new Date(NOW.getTime() + 1000))

    const [row, ...others] = await readKeywordMetrics([keyword])

    expect(others).toEqual([])
    expect(row).toMatchObject({ keywordNormalized: keyword, volumeLow: 1000, volumeHigh: 10000, trend3m: 12.5, bidLow: 0.91, competition: 'low' })
  })

  it('une recherche coupee par un redemarrage est redemandee une fois, puis fermee en echec', async () => {
    const queued = await store.enqueue({ campaignId: null, seeds: [`zinguerie ${STAMP}`] })
    runIds.push(queued.id)
    const cut = async () => {
      await db.query("update public.keyword_research_runs set status = 'running', started_at = now() - interval '1 hour' where id = $1", [queued.id])
      expect(await store.closeStaleRuns(new Date(NOW.getTime() - 15 * 60_000), NOW)).toBeGreaterThanOrEqual(1)
      return getKeywordRun(queued.id)
    }

    expect(await cut()).toMatchObject({ status: 'pending', outcome: 'failed', detail: STALE_RUN_DETAIL, finished_at: null })
    expect(await cut()).toMatchObject({ status: 'failed', outcome: 'failed', detail: STALE_RUN_DETAIL, finished_at: expect.any(String) })
  })

  it('une recherche sans reponse garde sa place, et son second essai se reconnait', async () => {
    const queued = await store.enqueue({ campaignId: null, seeds: [`faitage ${STAMP}`] })
    runIds.push(queued.id)
    await db.query("update public.keyword_research_runs set requested_at = '2000-01-01' where id = $1", [queued.id])
    expect(await store.claimNext(NOW)).toMatchObject({ id: queued.id, outcome: null })

    await store.askAgain(queued.id, 'Pas de résultats en 2 min.')

    expect((await pendingRunIds())[0]).toBe(queued.id)
    expect(await store.claimNext(NOW)).toMatchObject({ id: queued.id, status: 'running', outcome: 'failed' })
  })

  it('le resultat d une recherche s enregistre avec ses mots-cles', async () => {
    const queued = await store.enqueue({ campaignId: null, seeds: [`gouttiere ${STAMP}`] })
    runIds.push(queued.id)
    await store.finishRun(queued.id, { status: 'done', outcome: 'ok', detail: null, mode: 'ranges', keywords: [`gouttiere ${STAMP}`] }, NOW)

    expect(await getKeywordRun(queued.id)).toMatchObject({ status: 'done', outcome: 'ok', mode: 'ranges', ideas_count: 1, keywords: [`gouttiere ${STAMP}`] })
  })

  it('la base refuse une recherche sans graine ou de plus de 10, et des bornes inversees', async () => {
    await expect(db.query("insert into public.keyword_research_runs (seeds) values ('{}')")).rejects.toThrow(/check/)
    await expect(
      db.query('insert into public.keyword_research_runs (seeds) values ($1)', [Array.from({ length: 11 }, (_, i) => `mot ${i}`)]),
    ).rejects.toThrow(/check/)
    await expect(
      db.query("insert into public.keyword_metrics (keyword_normalized, keyword, volume_low, volume_high) values ($1, 'x', 100, 10)", [`borne ${STAMP}`]),
    ).rejects.toThrow(/check/)
  })
})

describe('droits', () => {
  it('ni la file ni les volumes ne se lisent ou ne s ecrivent sans la cle de service', async () => {
    const { rows } = await db.query<{ tbl: string; role: string; privilege: string }>(
      `select tbl, role, privilege
         from unnest(array['public.keyword_research_runs', 'public.keyword_metrics']) as tbl,
              unnest(array['anon', 'authenticated']) as role,
              unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as privilege
        where has_table_privilege(role, tbl, privilege)`,
    )
    expect(rows).toEqual([])
    const rls = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class where oid in ('public.keyword_research_runs'::regclass, 'public.keyword_metrics'::regclass)",
    )
    expect(rls.rows.every((row) => row.relrowsecurity)).toBe(true)
  })
})
