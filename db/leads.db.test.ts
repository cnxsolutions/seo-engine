// ─────────────────────────────────────────────────────────────────────────────
// P3 — the sites read and one prospect per company (migrations 035, 046), against the
// LOCAL Supabase: nobody but the service key touches them (TRUNCATE and the two
// functions included), a reading is recorded with its page (R4), a site that
// declares a SIREN sends its company back to qualification, a proven domain
// becomes its company's — out of reach of the AFNIC purge —, and a company
// settled without a prospect loses the one it had.
//
// Fictitious companies and `.example-p3.fr` names, AFNIC days of 1999. The
// addresses are at those fictitious names. Everything is deleted in afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { connect } from '../scripts/db-connect.mjs'
import { MIGRATIONS_DIR } from '../scripts/db-local-reset.mjs'
import { saveCompanies } from '@/lib/leads/companies'
import { markCompaniesChecked, purgeListedDomains, saveCandidateDomains, saveListedDomains } from '@/lib/leads/domains'
import { companiesToQualify, prospectFigures, saveProspects } from '@/lib/leads/prospects'
import { readingsFor, saveReadings, unreadDomains, type StoredSiteReading } from '@/lib/leads/sites'
import type { CreatedCompany } from '@/src/core/domain/leads/intake'
import type { Prospect } from '@/src/core/domain/leads/qualification'

const A = '916000001'
const B = '916000002'
const C = '916000003'
const E = '916000004'
/** Matched before 046: by the name alone, by the name and AFNIC's day, by the address, then opposed. */
const [BY_NAME, BY_DAY, BY_ADDRESS, OPPOSED] = ['916000005', '916000006', '916000007', '916000008']
const SIRENS = [A, B, C, E, BY_NAME, BY_DAY, BY_ADDRESS, OPPOSED]
const AFNIC_DAY = '1999-03-01'
const D = (name: string) => `${name}.example-p3.fr`
const OURS = (domain: string) => domain.endsWith('.example-p3.fr')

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
    address: { street: '12 RUE DU MOULIN', postalCode: '10000', city: 'TROYES', cityCode: '10387' },
  }
}

function reading(domain: string, overrides: Partial<StoredSiteReading> = {}): StoredSiteReading {
  return { domain, siteClass: 'faible', siteUrl: `https://${domain}/`, sirensFound: [], email: null, emailPage: null, nameSeen: null, addressSeen: null, ...overrides }
}

function prospect(siren: string, overrides: Partial<Prospect> = {}): Prospect {
  return {
    siren,
    domain: null,
    match: null,
    siteClass: null,
    email: null,
    emailPage: null,
    score: 50,
    contactFrom: '2026-12-13',
    contactUntil: '2027-01-09',
    ...overrides,
  }
}

async function domainRow(domain: string) {
  const { rows } = await db.query<{ siren: string | null; read: boolean; site_class: string | null; sirens_found: string[]; email: string | null; email_page: string | null }>(
    'select siren, read_at is not null as read, site_class, sirens_found, email, email_page from public.lead_domains where domain = $1',
    [domain],
  )
  return rows[0]
}

async function leadRow(siren: string) {
  const { rows } = await db.query<{ domain: string | null; match: string | null; site_class: string | null; email: string | null; score: number }>(
    'select domain, match, site_class, email, score from public.leads where siren = $1',
    [siren],
  )
  return rows[0]
}

async function isQualified(siren: string): Promise<boolean> {
  const { rows } = await db.query<{ qualified: boolean }>('select qualified_at is not null as qualified from public.lead_companies where siren = $1', [siren])
  return rows[0].qualified
}

async function setQualified(sirens: readonly string[], qualified: boolean): Promise<void> {
  await db.query(`update public.lead_companies set qualified_at = ${qualified ? 'now()' : 'null'} where siren = any($1::text[])`, [sirens])
}

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  await saveCompanies(SIRENS.map(company))
})

afterAll(async () => {
  // The prospects first: a domain one of them keeps cannot be deleted before it.
  await db?.query('delete from public.leads where siren = any($1::text[])', [SIRENS])
  await db?.query(`delete from public.lead_domains where domain like '%.example-p3.fr'`)
  await db?.query('delete from public.lead_companies where siren = any($1::text[])', [SIRENS])
  await db?.end()
})

describe('droits', () => {
  it('aucun droit pour les roles publics sur leads, TRUNCATE compris', async () => {
    const { rows } = await db.query<{ role: string; privilege: string }>(`
      select role, privilege
        from unnest(array['anon', 'authenticated']) as role,
             unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as privilege
       where has_table_privilege(role, 'public.leads', privilege)
    `)
    expect(rows).toEqual([])
  })

  it('RLS active', async () => {
    const { rows } = await db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where oid = 'public.leads'::regclass`)
    expect(rows[0].relrowsecurity).toBe(true)
  })

  it('les deux fonctions ne s executent qu avec la cle de service', async () => {
    const functions = ['public.lead_domains_save_readings(jsonb)', 'public.lead_save_prospects(jsonb, text[])']
    const { rows } = await db.query<{ fn: string; role: string }>(
      `select fn, role
         from unnest($1::text[]) as fn,
              unnest(array['public', 'anon', 'authenticated']) as role
        where has_function_privilege(role, fn, 'EXECUTE')`,
      [functions],
    )
    expect(rows).toEqual([])
    const service = await db.query<{ fn: string }>(`select fn from unnest($1::text[]) as fn where has_function_privilege('service_role', fn, 'EXECUTE')`, [functions])
    expect(service.rows.map((row) => row.fn)).toEqual(functions)
  })
})

describe('la lecture des sites', () => {
  it('rend les candidats avec leur entreprise, puis les domaines AFNIC, sans ceux qui n ont pas de site', async () => {
    await saveCandidateDomains([
      { domain: D('cand-a'), siren: A, dns: 'web' },
      { domain: D('cand-a-mail'), siren: A, dns: 'mail' },
    ])
    await saveListedDomains(AFNIC_DAY, [{ domain: D('afnic'), dns: 'web' }])

    const unread = (await unreadDomains(1_000_000)).filter((entry) => OURS(entry.domain))
    expect(unread).toEqual([
      { domain: D('cand-a'), company: { name: `ENTREPRISE FICTIVE ${A}`, street: '12 RUE DU MOULIN', postalCode: '10000', city: 'TROYES' } },
      { domain: D('afnic'), company: null },
    ])
  })

  it('enregistre la lecture avec la page de l adresse, et ne la rend plus a lire', async () => {
    await saveReadings([
      reading(D('cand-a'), { sirensFound: [A], email: `contact@${D('cand-a')}`, emailPage: `https://${D('cand-a')}/mentions-legales`, nameSeen: true }),
    ])
    expect(await domainRow(D('cand-a'))).toEqual({
      siren: A,
      read: true,
      site_class: 'faible',
      sirens_found: [A],
      email: `contact@${D('cand-a')}`,
      email_page: `https://${D('cand-a')}/mentions-legales`,
    })
    expect((await unreadDomains(1_000_000)).some((entry) => entry.domain === D('cand-a'))).toBe(false)
  })

  it('refuse une adresse sans sa page, un SIREN mal forme (R4) et une adresse sans fin, sans perdre les lectures voisines', async () => {
    const [noPage, badSiren, endless, fine] = ['sans-page', 'siren-faux', 'sans-fin', 'voisin'].map(D)
    await saveListedDomains(AFNIC_DAY, [noPage, badSiren, endless, fine].map((domain) => ({ domain, dns: 'web' as const })))

    const refused = await saveReadings([
      reading(noPage, { email: `contact@${noPage}` }),
      reading(badSiren, { sirensFound: ['12345'] }),
      reading(endless, { siteUrl: `https://${endless}/?suite=${'x'.repeat(2_048)}` }),
      reading(fine),
    ])

    expect(refused).toEqual([noPage, badSiren, endless])
    const nothing = { siren: null, read: true, site_class: null, sirens_found: [], email: null, email_page: null }
    for (const domain of refused) expect(await domainRow(domain)).toEqual(nothing)
    expect(await domainRow(fine)).toMatchObject({ read: true, site_class: 'faible' })
  })

  it('un site lu qui declare le SIREN d une entreprise deja qualifiee la remet a qualifier, et elle seule', async () => {
    await setQualified([A, B], true)
    await saveListedDomains(AFNIC_DAY, [{ domain: D('declare-b'), dns: 'web' }])
    await saveReadings([reading(D('declare-b'), { siteClass: 'correct', sirensFound: [B] })])
    expect(await isQualified(B)).toBe(false)
    expect(await isQualified(A)).toBe(true)
  })
})

describe('la qualification', () => {
  it('ne rend que les entreprises dont les domaines ont ete cherches et sans prospect calcule, par SIREN apres le curseur', async () => {
    await markCompaniesChecked([A, B, C])
    await setQualified([A, B, C], false)
    const ours = async (after: string | null) => (await companiesToQualify(after, 1_000)).filter((entry) => SIRENS.includes(entry.siren))

    expect(await ours('915999999')).toEqual([A, B, C].map((siren) => ({ siren, activity: '43.22A', createdOn: '2026-12-10', reviewedOn: null, establishedOn: null })))
    expect((await ours(A)).map((entry) => entry.siren)).toEqual([B, C])
  })

  it('rend les domaines essayes pour une entreprise et les sites qui declarent son SIREN', async () => {
    expect((await readingsFor([A])).filter((entry) => OURS(entry.domain)).map((entry) => entry.domain).sort()).toEqual([D('cand-a'), D('cand-a-mail')].sort())

    const forB = (await readingsFor([B])).filter((entry) => OURS(entry.domain))
    expect(forB).toEqual([
      expect.objectContaining({ domain: D('declare-b'), siren: null, dns: 'web', registeredOn: AFNIC_DAY, siteClass: 'correct', sirensFound: [B] }),
    ])
    expect(forB[0].readAt).not.toBeNull()
  })

  it('ecrit le prospect, et rattache a l entreprise le domaine AFNIC que son SIREN prouve : la purge ne l atteint plus', async () => {
    await saveProspects([prospect(B, { domain: D('declare-b'), match: 'siren', siteClass: 'correct', score: 30 })], [])
    expect(await leadRow(B)).toEqual({ domain: D('declare-b'), match: 'siren', site_class: 'correct', email: null, score: 30 })
    expect((await domainRow(D('declare-b'))).siren).toBe(B)
    expect(await isQualified(B)).toBe(true)

    expect(await purgeListedDomains('2000-01-01')).toBeGreaterThanOrEqual(1)
    expect(await domainRow(D('afnic'))).toBeUndefined()
    expect(await domainRow(D('declare-b'))).toBeDefined()
  })

  it('un prospect recalcule remplace l ancien', async () => {
    await saveProspects([prospect(B, { domain: D('declare-b'), match: 'siren', siteClass: 'correct', score: 90 })], [])
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from public.leads where siren = $1', [B])
    expect(rows[0].n).toBe(1)
    expect((await leadRow(B)).score).toBe(90)
  })

  it('une entreprise reglee sans prospect perd le sien et compte comme qualifiee', async () => {
    await saveProspects([], [B])
    expect(await leadRow(B)).toBeUndefined()
    expect(await isQualified(B)).toBe(true)
  })

  it('un domaine prouve est repris a l entreprise qui l avait seulement essaye, qui est revue', async () => {
    await saveCandidateDomains([{ domain: D('essaye-par-c'), siren: C, dns: 'web' }])
    await saveReadings([reading(D('essaye-par-c'), { sirensFound: [A] })])
    await setQualified([C], true)

    await saveProspects([prospect(A, { domain: D('essaye-par-c'), match: 'siren', siteClass: 'faible' })], [])
    expect((await domainRow(D('essaye-par-c'))).siren).toBe(A)
    expect(await isQualified(C)).toBe(false)
    expect(await isQualified(A)).toBe(true)
  })

  it('un site qui declare deux SIREN reste au premier qui l a prouve, sans revoir l autre', async () => {
    await saveCandidateDomains([{ domain: D('deux'), siren: E, dns: 'web' }])
    await saveReadings([reading(D('deux'), { sirensFound: [E, C] })])
    await setQualified([E], true)

    await saveProspects([prospect(C, { domain: D('deux'), match: 'siren', siteClass: 'faible' })], [])
    expect((await domainRow(D('deux'))).siren).toBe(E)
    expect((await leadRow(C)).domain).toBe(D('deux'))
    expect(await isQualified(E)).toBe(true)
  })

  it('une entreprise dont le domaine porte le prospect d une autre ne s efface pas en silence (purge de P6)', async () => {
    await expect(db.query('delete from public.lead_companies where siren = $1', [E])).rejects.toThrow(/leads_domain_fkey/)
    expect(await domainRow(D('deux'))).toBeDefined()
  })

  it('refuse un domaine inconnu, un rapprochement sans domaine, et une adresse sans site', async () => {
    const insert = (domain: string | null, match: string | null, email: string | null) =>
      db.query(
        `insert into public.leads (siren, domain, match, email, email_page, score, contact_from, contact_until)
         values ($1, $2, $3, $4, $5, 50, '2026-12-13', '2027-01-09')`,
        [E, domain, match, email, email ? `https://${D('cand-e')}/contact` : null],
      )
    await expect(insert(D('inconnu'), 'siren', null)).rejects.toThrow(/leads_domain_fkey/)
    await expect(insert(null, 'siren', null)).rejects.toThrow(/leads_domain_match/)
    await expect(insert(null, null, `contact@${D('cand-e')}`)).rejects.toThrow(/leads_email/)
    expect(await leadRow(E)).toBeUndefined()
  })

  it('compte les sites lus, les prospects, ceux au site confirme et ceux avec une adresse', async () => {
    const before = await prospectFigures()
    await saveCandidateDomains([{ domain: D('cand-e'), siren: E, dns: 'web' }])
    await saveReadings([reading(D('cand-e'), { sirensFound: [E], email: `contact@${D('cand-e')}`, emailPage: `https://${D('cand-e')}/contact` })])
    await saveProspects(
      [prospect(E, { domain: D('cand-e'), match: 'siren', siteClass: 'faible', email: `contact@${D('cand-e')}`, emailPage: `https://${D('cand-e')}/contact` })],
      [],
    )
    const after = await prospectFigures()
    expect(after.sitesRead - before.sitesRead).toBe(1)
    expect(after.prospects - before.prospects).toBe(1)
    expect(after.proven - before.proven).toBe(1)
    expect(after.withEmail - before.withEmail).toBe(1)
  })

  it('rend l adresse du siege vue sur le site, et null quand elle n a pas ete cherchee (046)', async () => {
    await saveCandidateDomains([{ domain: D('siege'), siren: E, dns: 'web' }])
    const seen = async () => (await readingsFor([E])).find((entry) => entry.domain === D('siege'))?.addressSeen
    expect(await seen()).toBeNull()
    for (const addressSeen of [true, false, null]) {
      await saveReadings([reading(D('siege'), { nameSeen: true, addressSeen })])
      expect(await seen()).toBe(addressSeen)
    }
  })

  it('une entreprise effacee emporte son prospect', async () => {
    await saveProspects([prospect(A, { domain: D('cand-a'), match: 'siren', siteClass: 'faible' })], [])
    // A owns cand-a, cand-a-mail and essaye-par-c, and no other company's prospect keeps one of them.
    await db.query('delete from public.lead_companies where siren = $1', [A])
    expect(await leadRow(A)).toBeUndefined()
    expect(await domainRow(D('cand-a'))).toBeUndefined()
  })
})

describe('le nom seul ne rapproche plus (046)', () => {
  const migration = readFileSync(join(MIGRATIONS_DIR, '046_lead_address_match.sql'), 'utf8')
  const matched = [BY_NAME, BY_DAY, BY_ADDRESS, OPPOSED]

  async function states() {
    const { rows } = await db.query<{ siren: string; read: boolean; qualified: boolean; address: boolean }>(
      `select c.siren, d.read_at is not null as read, c.qualified_at is not null as qualified, l.email is not null as address
         from public.lead_companies c
         join public.leads l on l.siren = c.siren
         join public.lead_domains d on d.domain = l.domain
        where c.siren = any($1::text[]) order by c.siren`,
      [matched],
    )
    return Object.fromEntries(rows.map(({ siren, ...state }) => [siren, state]))
  }

  it('la migration rend ces sites a la nuit et retire leur adresse d ici la, puis ne change plus rien', async () => {
    const domain = (siren: string) => D(`nom-${siren}`)
    const found = (siren: string) => ({ email: `contact@${domain(siren)}`, emailPage: `https://${domain(siren)}/contact` })
    await saveCandidateDomains(matched.map((siren) => ({ domain: domain(siren), siren, dns: 'web' as const })))
    await saveReadings(matched.map((siren) => reading(domain(siren), { ...found(siren), nameSeen: true, addressSeen: siren === BY_ADDRESS ? true : null })))
    await db.query("update public.lead_domains set registered_on = '2026-12-05' where domain = $1", [domain(BY_DAY)])
    await saveProspects(matched.map((siren) => prospect(siren, { domain: domain(siren), match: 'indice', siteClass: 'faible', ...found(siren) })), [])
    await db.query('update public.leads set opposed_at = now(), email = null, email_page = null where siren = $1', [OPPOSED])

    // Rolled back: the migration touches every prospect of the base, not only ours.
    await db.query('begin')
    try {
      await db.query(migration)
      expect(await states()).toEqual({
        [BY_NAME]: { read: false, qualified: false, address: false },
        [BY_DAY]: { read: false, qualified: false, address: true },
        [BY_ADDRESS]: { read: true, qualified: true, address: true },
        // Never written to again; qualified anew, it would lose the trace of its e-mails.
        [OPPOSED]: { read: false, qualified: true, address: false },
      })

      // The night reads them again with the new rule; a second run finds nothing left to do.
      await db.query("update public.lead_domains set read_at = now(), address_seen = (siren <> $2) where domain = any($1::text[])", [matched.map(domain), BY_DAY])
      await db.query('update public.lead_companies set qualified_at = now() where siren = any($1::text[])', [matched])
      await db.query('update public.leads set email = $2, email_page = $3 where siren = $1', [BY_NAME, found(BY_NAME).email, found(BY_NAME).emailPage])
      const before = await states()
      await db.query(migration)
      expect(await states()).toEqual(before)
    } finally {
      await db.query('rollback')
    }
  })
})
