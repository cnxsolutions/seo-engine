// ─────────────────────────────────────────────────────────────────────────────
// L12a — le cache SERP par moteur, contre le Supabase LOCAL (migration 030)
//
// Google et Bing gardent chacun leur lecture d'une même requête, une seule par
// moteur, et l'upsert de lib/serp/cache.ts trouve l'index qu'il nomme. Les
// lignes portent une requête unique, retirées en afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { connect } from '../scripts/db-connect.mjs'

const QUERY = `plombier test ${Date.now().toString(36)}`

let db: Client

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
})

afterAll(async () => {
  await db?.query('delete from public.serp_snapshots where query = $1', [QUERY])
  await db?.end()
})

/** L'écriture de lib/serp/cache.ts, en SQL : `on conflict` sur les trois colonnes de l'index. */
async function write(engine: string, questions: string[]): Promise<void> {
  await db.query(
    `insert into public.serp_snapshots (query, locale, engine, payload, fetched_at)
     values ($1, 'fr-FR', $2, $3, now())
     on conflict (query, locale, engine) do update set payload = excluded.payload, fetched_at = excluded.fetched_at`,
    [QUERY, engine, JSON.stringify({ organic: [], peopleAlsoAsk: questions, relatedSearches: [], blocked: null })],
  )
}

describe('serp_snapshots par moteur (030)', () => {
  it('une ligne existante sans moteur est une lecture Google', async () => {
    await db.query(`insert into public.serp_snapshots (query, locale, payload) values ($1, 'fr-FR', '{}')`, [QUERY])
    const { rows } = await db.query<{ engine: string }>('select engine from public.serp_snapshots where query = $1', [QUERY])
    expect(rows).toEqual([{ engine: 'google' }])
  })

  it('Google et Bing gardent chacun leur lecture de la même requête, une seule par moteur', async () => {
    await write('google', ['Question Google ?'])
    await write('bing', ['Question Bing ?'])
    await write('bing', ['Question Bing relue ?'])

    const { rows } = await db.query<{ engine: string; questions: string[] }>(
      `select engine, payload->'peopleAlsoAsk' as questions from public.serp_snapshots where query = $1 order by engine`,
      [QUERY],
    )
    expect(rows).toEqual([
      { engine: 'bing', questions: ['Question Bing relue ?'] },
      { engine: 'google', questions: ['Question Google ?'] },
    ])
  })

  it('refuse un moteur inconnu', async () => {
    await expect(write('yahoo', [])).rejects.toThrow(/serp_snapshots_engine_check/)
  })

  it("l'index unique porte les trois colonnes, sous le nom que la 011 ne recrée pas", async () => {
    const { rows } = await db.query<{ indexdef: string }>(
      `select indexdef from pg_indexes where schemaname = 'public' and indexname = 'idx_serp_snapshots_query_locale'`,
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].indexdef).toMatch(/\(query, locale, engine\)/)
  })
})
