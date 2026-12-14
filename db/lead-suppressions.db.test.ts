// ─────────────────────────────────────────────────────────────────────────────
// P0 — the opposition list of the prospecting module (migration 031), against
// the LOCAL Supabase: nobody but the service key touches it (TRUNCATE
// included), it keeps fingerprints and SIRENs only, and an opposition recorded
// once is found again however the address is written.
//
// Every row created here is deleted in afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { connect } from '../scripts/db-connect.mjs'
import { emailFingerprint, isSuppressed, suppress } from '@/lib/leads/suppressions'

const STAMP = Date.now().toString(36)
const ADDRESS = `opposition-${STAMP}@plomberie-test.fr`

let db: Client

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
})

afterAll(async () => {
  const fingerprint = await emailFingerprint(ADDRESS)
  await db?.query(`delete from public.lead_suppressions where value = $1`, [fingerprint])
  await db?.end()
})

describe('lead_suppressions', () => {
  it('aucun droit pour les roles publics, TRUNCATE compris', async () => {
    const { rows } = await db.query<{ role: string; privilege: string }>(`
      select role, privilege
        from unnest(array['anon', 'authenticated']) as role,
             unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as privilege
       where has_table_privilege(role, 'public.lead_suppressions', privilege)
    `)
    expect(rows).toEqual([])
  })

  it('refuse une adresse en clair a la place d une empreinte, et un SIREN mal forme', async () => {
    await expect(
      db.query(`insert into public.lead_suppressions (kind, value, reason) values ('email', $1, 'manuel')`, [ADDRESS]),
    ).rejects.toThrow(/lead_suppressions_value_shape/)
    await expect(
      db.query(`insert into public.lead_suppressions (kind, value, reason) values ('siren', '12345', 'manuel')`),
    ).rejects.toThrow(/lead_suppressions_value_shape/)
  })

  it('retrouve une opposition sous une autre ecriture de l adresse, et ne la double pas', async () => {
    expect(await isSuppressed({ email: ADDRESS })).toBe(false)

    await suppress('email', ADDRESS, 'opposition')
    await suppress('email', ADDRESS.toUpperCase(), 'plainte')

    expect(await isSuppressed({ email: ` ${ADDRESS.toUpperCase()} ` })).toBe(true)
    const { rows } = await db.query<{ reason: string }>(
      `select reason from public.lead_suppressions where value = $1`,
      [await emailFingerprint(ADDRESS)],
    )
    // La premiere opposition est gardee : c'est quand la personne l'a demandee.
    expect(rows).toEqual([{ reason: 'opposition' }])
  })
})
