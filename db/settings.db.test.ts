// ─────────────────────────────────────────────────────────────────────────────
// L8 — « Paramètres » against the LOCAL Supabase: a group saved from the screen
// reaches the table encrypted, is read back by a fresh store, is out of reach
// of the public key, and goes away when the operator returns to the server.
//
// One group only (`serpapi`). The local base's own row for it, if a developer
// saved one, is put back in afterAll. RLS on the table is checked with every
// other table by db/rls.db.test.ts.
// ─────────────────────────────────────────────────────────────────────────────

import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest'
import type { Client } from 'pg'
import { connect } from '../scripts/db-connect.mjs'
import { createSettingsRepository } from '@/lib/settings/repository'
import { revertGroup, saveGroup, type SettingsServiceDeps } from '@/lib/settings/service'
import { createSettingsStore } from '@/lib/settings/store'

const GROUP = 'serpapi'
const SECRET = `serp-${Date.now().toString(36)}-0123456789abcdef`
const ENV = { SETTINGS_ENCRYPTION_KEY: randomBytes(32).toString('base64') }

let db: Client
let previous: { payload: string; updated_at: string } | null = null

function deps(): SettingsServiceDeps {
  const repository = createSettingsRepository()
  return { repository, env: ENV, store: createSettingsStore({ repository, env: ENV, now: Date.now }) }
}

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  const { rows } = await db.query<{ payload: string; updated_at: string }>(
    'select payload, updated_at::text from public.app_settings where group_id = $1',
    [GROUP],
  )
  previous = rows[0] ?? null
  // Rows of the local base sealed with the developer's key read as « illisible » here: expected, and quiet.
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'info').mockImplementation(() => undefined)
})

afterAll(async () => {
  if (!db) return
  await db.query('delete from public.app_settings where group_id = $1', [GROUP])
  if (previous) {
    await db.query('insert into public.app_settings (group_id, payload, updated_at) values ($1, $2, $3)', [GROUP, previous.payload, previous.updated_at])
  }
  await db.end()
  vi.restoreAllMocks()
})

describe('Paramètres — la table app_settings (migration 028)', () => {
  it('enregistre chiffré : la base ne voit que du chiffre, un nouveau cache relit la valeur', async () => {
    expect(await saveGroup(GROUP, { values: { apiKey: SECRET } }, deps())).toMatchObject({ ok: true, view: { source: 'screen' } })

    const { rows } = await db.query<{ payload: string }>('select payload from public.app_settings where group_id = $1', [GROUP])
    expect(rows).toHaveLength(1)
    expect(rows[0].payload.startsWith('v1.')).toBe(true)
    expect(rows[0].payload).not.toContain(SECRET)

    const settings = await deps().store.read()
    expect(settings.serpapi).toMatchObject({ source: 'screen', values: { apiKey: SECRET } })
  })

  it('la clé publique n’en lit rien', async () => {
    const anon = inject('supabaseAnonKey')
    const response = await fetch(`${inject('supabaseApiUrl')}/rest/v1/app_settings?select=group_id,payload`, {
      headers: { apikey: anon, Authorization: `Bearer ${anon}` },
    })
    const body = (await response.json().catch(() => null)) as unknown
    expect(response.ok ? body : []).toEqual([])
  })

  it('refuse un groupe que le moteur ne connaît pas', async () => {
    await expect(db.query(`insert into public.app_settings (group_id, payload) values ('supabase', 'x')`)).rejects.toThrow()
  })

  it('« Revenir à la valeur du serveur » efface la ligne', async () => {
    expect(await revertGroup(GROUP, deps())).toMatchObject({ ok: true })
    const { rows } = await db.query('select 1 from public.app_settings where group_id = $1', [GROUP])
    expect(rows).toHaveLength(0)
  })
})
