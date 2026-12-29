// ─────────────────────────────────────────────────────────────────────────────
// P1 — the companies kept by the daily collection and the record of each day
// (migration 033), against the LOCAL Supabase: nobody but the service key
// touches them (TRUNCATE included), a company read twice stays one row, and a
// day is recorded with its figures.
//
// Fictitious companies (valid numbers, no real business), and days of 1999
// that no real collection uses. Everything is deleted in afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { connect } from '../scripts/db-connect.mjs'
import { saveCompanies, saveEstablished } from '@/lib/leads/companies'
import { doneDaysSince, doneDepartments, failCollection, finishCollection, latestCollections, startCollection } from '@/lib/leads/collections'
import { opposedSirens, suppress } from '@/lib/leads/suppressions'
import type { CreatedCompany } from '@/src/core/domain/leads/intake'

const SIRENS = ['912345675', '912345683', '912345691', '912345709']
const DAYS = ['1999-01-04', '1999-01-05']

let db: Client

function company(siren: string, overrides: Partial<CreatedCompany> = {}): CreatedCompany {
  return {
    siren,
    siret: `${siren}00017`,
    name: `ENTREPRISE FICTIVE ${siren}`,
    legalCategory: '5499',
    activity: '43.22A',
    activityNomenclature: 'NAFRev2',
    diffusion: 'O',
    administrativeState: 'A',
    createdOn: '2026-12-10',
    address: { street: '1 RUE DE L EXEMPLE', postalCode: '10000', city: 'TROYES', cityCode: '10387' },
    ...overrides,
  }
}

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
})

afterAll(async () => {
  await db?.query('delete from public.lead_companies where siren = any($1::text[])', [SIRENS])
  await db?.query('delete from public.lead_collections where day = any($1::date[])', [DAYS])
  await db?.query(`delete from public.lead_suppressions where kind = 'siren' and value = any($1::text[])`, [SIRENS])
  await db?.end()
})

describe('droits', () => {
  it('aucun droit pour les roles publics sur les deux tables, TRUNCATE compris', async () => {
    const { rows } = await db.query<{ tbl: string; role: string; privilege: string }>(`
      select tbl, role, privilege
        from unnest(array['public.lead_companies', 'public.lead_collections']) as tbl,
             unnest(array['anon', 'authenticated']) as role,
             unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as privilege
       where has_table_privilege(role, tbl, privilege)
    `)
    expect(rows).toEqual([])
  })

  it('accepte le groupe de reglages « prospection », et toujours pas un groupe inconnu', async () => {
    await db.query('begin')
    try {
      await expect(db.query(`insert into public.app_settings (group_id, payload) values ('prospection', 'x') on conflict (group_id) do nothing`)).resolves.toBeDefined()
      await expect(db.query(`insert into public.app_settings (group_id, payload) values ('inconnu', 'x')`)).rejects.toThrow(/app_settings_group_id_check/)
    } finally {
      await db.query('rollback')
    }
  })
})

describe('lead_companies', () => {
  it('une entreprise relue reste une ligne : la fiche se met a jour, la date de premiere collecte non', async () => {
    await saveCompanies([company(SIRENS[0]), company(SIRENS[1])])
    const { rows: [first] } = await db.query<{ created_at: Date }>('select created_at from public.lead_companies where siren = $1', [SIRENS[0]])

    await saveCompanies([company(SIRENS[0], { name: 'NOUVEAU NOM FICTIF', address: { street: null, postalCode: '10000', city: 'TROYES', cityCode: '10387' } })])

    const { rows } = await db.query<{ name: string; street: string | null; created_at: Date }>(
      'select name, street, created_at from public.lead_companies where siren = $1',
      [SIRENS[0]],
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ name: 'NOUVEAU NOM FICTIF', street: null })
    expect(rows[0].created_at.getTime()).toBe(first.created_at.getTime())
  })

  it('refuse un numero mal forme ou un nom vide', async () => {
    await expect(saveCompanies([company('12345')])).rejects.toThrow(/entreprises non enregistrées/)
    await expect(saveCompanies([company(SIRENS[2], { name: '  ' })])).rejects.toThrow(/entreprises non enregistrées/)
  })
})

describe('lead_collections', () => {
  it('ouvre une journee, la referme avec ses chiffres, et la reconnait comme faite', async () => {
    await startCollection('sirene', DAYS[0])
    await finishCollection('sirene', DAYS[0], { read: 3, kept: 1, excluded: { personne_physique: 2 } })

    expect((await doneDaysSince('sirene', '1999-01-01')).has(DAYS[0])).toBe(true)
    const { rows: [row] } = await db.query('select status, read_count, kept_count, excluded, finished_at from public.lead_collections where day = $1', [DAYS[0]])
    expect(row).toMatchObject({ status: 'done', read_count: 3, kept_count: 1, excluded: { personne_physique: 2 } })
    expect(row.finished_at).not.toBeNull()
  })

  it('une journee en echec n est pas faite, et se rouvre a zero au passage suivant', async () => {
    await startCollection('sirene', DAYS[1])
    await failCollection('sirene', DAYS[1], 'Sirene a répondu 503')
    expect((await doneDaysSince('sirene', '1999-01-01')).has(DAYS[1])).toBe(false)

    await startCollection('sirene', DAYS[1])
    const { rows } = await db.query('select status, error_message, finished_at from public.lead_collections where day = $1', [DAYS[1]])
    expect(rows).toEqual([{ status: 'running', error_message: null, finished_at: null }])
    expect((await latestCollections(500)).some((collection) => collection.day === DAYS[1])).toBe(true)
  })
})

describe('les cabinets deja installes (P9e, migration 051)', () => {
  it('un departement lu est fait ; en echec, il ne l est pas', async () => {
    await startCollection('sirene_stock', DAYS[0], '10')
    await finishCollection('sirene_stock', DAYS[0], { read: 95, kept: 60, excluded: { personne_physique: 35 } })
    await startCollection('sirene_stock', DAYS[1], '2A')
    await failCollection('sirene_stock', DAYS[1], 'Sirene a répondu 503')

    const done = await doneDepartments()
    expect(done.has('10')).toBe(true)
    expect(done.has('2A')).toBe(false)
    expect((await latestCollections(500)).find(({ source, day }) => source === 'sirene_stock' && day === DAYS[0])).toMatchObject({ department: '10', keptCount: 60 })
    // La journee des creations du meme jour reste la sienne.
    expect((await latestCollections(500)).find(({ source, day }) => source === 'sirene' && day === DAYS[0])).toMatchObject({ department: null })
  })

  it('une collecte sans departement, ou un departement ailleurs, est refusee', async () => {
    await expect(startCollection('sirene_stock', DAYS[0])).rejects.toThrow(/collecte non ouverte/)
    await expect(startCollection('sirene', DAYS[0], '10')).rejects.toThrow(/collecte non ouverte/)
  })

  it('une entreprise deja connue garde sa source et son nom', async () => {
    await saveCompanies([company(SIRENS[0], { name: 'CONNUE' })])
    await saveEstablished([company(SIRENS[0], { name: 'RELUE' }), company(SIRENS[3], { name: 'CABINET' })])
    const { rows } = await db.query('select name, source from public.lead_companies where siren = any($1::text[]) order by name', [[SIRENS[0], SIRENS[3]]])
    expect(rows).toEqual([{ name: 'CABINET', source: 'sirene_stock' }, { name: 'CONNUE', source: 'sirene' }])
  })
})

describe('opposedSirens', () => {
  it('retrouve en une lecture les entreprises opposees d une journee', async () => {
    await suppress('siren', SIRENS[2], 'manuel')
    expect(await opposedSirens([SIRENS[0], `${SIRENS[2].slice(0, 3)} ${SIRENS[2].slice(3)}`, 'pas-un-numero'])).toEqual(new Set([SIRENS[2]]))
  })
})
