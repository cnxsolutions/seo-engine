// ─────────────────────────────────────────────────────────────────────────────
// P2 — the domains (migration 034), against the LOCAL Supabase: nobody but the
// service key touches them (TRUNCATE included), each source writes only its
// own columns, a company deleted takes its domains along, the purge spares
// what a company claimed, and a day is recorded once per source.
//
// Fictitious companies and `.example-p2.fr` names, days of 1999. Everything is
// deleted in afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { connect } from '../scripts/db-connect.mjs'
import { saveCompanies } from '@/lib/leads/companies'
import { doneDaysSince, finishCollection, startCollection } from '@/lib/leads/collections'
import {
  domainFigures,
  markCompaniesChecked,
  purgeListedDomains,
  saveCandidateDomains,
  saveListedDomains,
  uncheckedCompanies,
} from '@/lib/leads/domains'
import type { CreatedCompany } from '@/src/core/domain/leads/intake'

const SIRENS = ['913000001', '913000002', '913000003']
const DAY = '1999-02-01'
const D = (name: string) => `${name}.example-p2.fr`

let db: Client

function company(siren: string): CreatedCompany {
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
    address: { street: null, postalCode: '10000', city: 'TROYES', cityCode: '10387' },
  }
}

async function row(domain: string) {
  const { rows } = await db.query<{ registered_on: string | null; siren: string | null; dns: string }>(
    `select to_char(registered_on, 'YYYY-MM-DD') as registered_on, siren, dns from public.lead_domains where domain = $1`,
    [domain],
  )
  return rows[0]
}

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  await saveCompanies(SIRENS.map(company))
})

afterAll(async () => {
  await db?.query(`delete from public.lead_domains where domain like '%.example-p2.fr'`)
  await db?.query('delete from public.lead_companies where siren = any($1::text[])', [SIRENS])
  await db?.query(`delete from public.lead_collections where day = $1`, [DAY])
  await db?.end()
})

describe('droits', () => {
  it('aucun droit pour les roles publics sur lead_domains, TRUNCATE compris', async () => {
    const { rows } = await db.query<{ role: string; privilege: string }>(`
      select role, privilege
        from unnest(array['anon', 'authenticated']) as role,
             unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as privilege
       where has_table_privilege(role, 'public.lead_domains', privilege)
    `)
    expect(rows).toEqual([])
  })

  it('RLS active', async () => {
    const { rows } = await db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where oid = 'public.lead_domains'::regclass`)
    expect(rows[0].relrowsecurity).toBe(true)
  })
})

describe('lead_domains', () => {
  it('chaque source n ecrit que ses colonnes : AFNIC puis candidat, puis l inverse', async () => {
    await saveListedDomains('1999-01-31', [{ domain: D('afnic-puis-candidat'), dns: 'empty' }])
    await saveCandidateDomains([{ domain: D('afnic-puis-candidat'), siren: SIRENS[0], dns: 'web' }])
    expect(await row(D('afnic-puis-candidat'))).toEqual({ registered_on: '1999-01-31', siren: SIRENS[0], dns: 'web' })

    await saveCandidateDomains([{ domain: D('candidat-puis-afnic'), siren: SIRENS[1], dns: 'mail' }])
    await saveListedDomains('1999-01-31', [{ domain: D('candidat-puis-afnic'), dns: 'web' }])
    expect(await row(D('candidat-puis-afnic'))).toEqual({ registered_on: '1999-01-31', siren: SIRENS[1], dns: 'web' })
  })

  it('refuse un nom invalide, un resultat DNS inconnu, et une ligne sans source', async () => {
    await expect(saveListedDomains(DAY, [{ domain: 'Pas Un Domaine', dns: 'web' }])).rejects.toThrow(/domaines non enregistrés/)
    await expect(db.query(`insert into public.lead_domains (domain, registered_on, dns) values ($1, $2, 'peut-etre')`, [D('dns-faux'), DAY])).rejects.toThrow(/check/)
    await expect(db.query(`insert into public.lead_domains (domain, dns) values ($1, 'web')`, [D('sans-source')])).rejects.toThrow(/lead_domains_has_source/)
  })

  it('une entreprise effacee emporte ses domaines', async () => {
    await saveCandidateDomains([{ domain: D('emporte'), siren: SIRENS[2], dns: 'web' }])
    await db.query('delete from public.lead_companies where siren = $1', [SIRENS[2]])
    expect(await row(D('emporte'))).toBeUndefined()
    await saveCompanies([company(SIRENS[2])])
  })

  it('la purge efface les domaines AFNIC anciens sans entreprise, et rien d autre', async () => {
    await saveListedDomains('1999-01-01', [{ domain: D('ancien-orphelin'), dns: 'web' }, { domain: D('ancien-reclame'), dns: 'web' }])
    await saveCandidateDomains([{ domain: D('ancien-reclame'), siren: SIRENS[0], dns: 'web' }])
    await saveListedDomains('1999-03-01', [{ domain: D('recent-orphelin'), dns: 'web' }])

    expect(await purgeListedDomains('1999-02-01')).toBeGreaterThanOrEqual(1)
    expect(await row(D('ancien-orphelin'))).toBeUndefined()
    expect(await row(D('ancien-reclame'))).toBeDefined()
    expect(await row(D('recent-orphelin'))).toBeDefined()
  })

  it('compte les domaines trouves pour les entreprises, et ceux qui ont un site', async () => {
    const before = await domainFigures()
    await saveCandidateDomains([{ domain: D('compte-site'), siren: SIRENS[1], dns: 'web' }, { domain: D('compte-mail'), siren: SIRENS[1], dns: 'mail' }])
    const after = await domainFigures()
    expect(after.found - before.found).toBe(2)
    expect(after.withSite - before.withSite).toBe(1)
  })
})

describe('lead_companies.domains_checked_at', () => {
  it('une entreprise a verifier le reste jusqu a ce qu on la marque', async () => {
    const pending = async () => new Set((await uncheckedCompanies(100_000)).map((entry) => entry.siren))
    expect((await pending()).has(SIRENS[0])).toBe(true)
    expect((await uncheckedCompanies(100_000)).find((entry) => entry.siren === SIRENS[0])).toMatchObject({ name: `ENTREPRISE FICTIVE ${SIRENS[0]}`, city: 'TROYES' })

    await markCompaniesChecked([SIRENS[0]])
    expect((await pending()).has(SIRENS[0])).toBe(false)
    expect((await pending()).has(SIRENS[1])).toBe(true)
  })

  it('lit plus de 1 000 entreprises a verifier, au-dela de ce que l API rend d un coup', async () => {
    // 1 200 entreprises fictives, 914000000 a 914001199, effacees a la fin du test.
    const many = Array.from({ length: 1_200 }, (_, i) => company(String(914_000_000 + i)))
    try {
      await saveCompanies(many)
      const pending = new Set((await uncheckedCompanies(100_000)).map((entry) => entry.siren))
      expect(many.filter((entry) => pending.has(entry.siren))).toHaveLength(1_200)
    } finally {
      await db.query(`delete from public.lead_companies where siren between '914000000' and '914001199'`)
    }
  })

  it('une entreprise relue par la collecte ne perd pas sa verification', async () => {
    await markCompaniesChecked([SIRENS[1]])
    await saveCompanies([company(SIRENS[1])])
    expect((await uncheckedCompanies(100_000)).some((entry) => entry.siren === SIRENS[1])).toBe(false)
  })
})

describe('lead_collections.source', () => {
  it('la meme journee se lit une fois par source, chacune avec ses chiffres', async () => {
    await startCollection('sirene', DAY)
    await finishCollection('sirene', DAY, { read: 10, kept: 3, excluded: { personne_physique: 7 } })
    await startCollection('afnic', DAY)
    await finishCollection('afnic', DAY, { read: 4482, kept: 4481, excluded: { nom_illisible: 1 } })
    // Rouvrir une source ne touche pas l'autre.
    await startCollection('afnic', DAY)

    const { rows } = await db.query<{ source: string; status: string; kept_count: number }>(
      'select source, status, kept_count from public.lead_collections where day = $1 order by source',
      [DAY],
    )
    expect(rows).toEqual([
      { source: 'afnic', status: 'running', kept_count: 0 },
      { source: 'sirene', status: 'done', kept_count: 3 },
    ])
    expect((await doneDaysSince('sirene', '1999-01-01')).has(DAY)).toBe(true)
    expect((await doneDaysSince('afnic', '1999-01-01')).has(DAY)).toBe(false)
  })

  it('refuse une source inconnue', async () => {
    await expect(db.query(`insert into public.lead_collections (source, day, status) values ('autre', '1999-02-02', 'done')`)).rejects.toThrow(/lead_collections_source_check/)
  })
})
