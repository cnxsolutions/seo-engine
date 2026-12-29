// ─────────────────────────────────────────────────────────────────────────────
// P3c — the review at J+30 and J+60 (migration 036), against the LOCAL
// Supabase: only the service key runs the three functions, the rule picks the
// companies still without a site at the right day and no other, a review gives
// back to the night's reading the sites that showed none, and a candidate found
// for a homonym no longer takes a domain from the company it belongs to.
//
// Fictitious companies and `.example-p3c.fr` names. Everything is deleted in
// afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { connect } from '../scripts/db-connect.mjs'
import { companiesDueForReview, markCompaniesReviewed, saveCompanies, saveEstablished } from '@/lib/leads/companies'
import { saveCandidateDomains, saveListedDomains } from '@/lib/leads/domains'
import { saveReadings } from '@/lib/leads/sites'
import { shiftDay } from '@/src/core/domain/leads/collection-days'
import type { CreatedCompany } from '@/src/core/domain/leads/intake'

const TODAY = '2026-12-19'
const ago = (days: number) => shiftDay(TODAY, -days)
const D = (name: string) => `${name}.example-p3c.fr`

/** One company per case of the rule: created, domains looked for, reviewed — days ago —, and its prospect. */
interface Case {
  siren: string
  created: number
  checked: number
  reviewed: number | null
  qualified: boolean
  /** null: no prospect (a client, or opposed); 'none': a prospect without a site; else the class of its site. */
  lead: null | 'none' | 'faible' | 'construction'
  /** Already in business when it was read (P9e). */
  established?: true
}

const CASES = {
  dueFirst: { siren: '917000001', created: 31, checked: 25, reviewed: null, qualified: true, lead: 'none' },
  tooYoung: { siren: '917000002', created: 29, checked: 25, reviewed: null, qualified: true, lead: 'none' },
  checkedLate: { siren: '917000003', created: 31, checked: 10, reviewed: null, qualified: true, lead: 'none' },
  hasSite: { siren: '917000004', created: 31, checked: 25, reviewed: null, qualified: true, lead: 'faible' },
  construction: { siren: '917000005', created: 31, checked: 25, reviewed: null, qualified: true, lead: 'construction' },
  dueSecond: { siren: '917000006', created: 61, checked: 55, reviewed: 25, qualified: true, lead: 'none' },
  reviewedLate: { siren: '917000007', created: 70, checked: 64, reviewed: 5, qualified: true, lead: 'none' },
  secondTooSoon: { siren: '917000008', created: 61, checked: 55, reviewed: 10, qualified: true, lead: 'none' },
  notQualified: { siren: '917000009', created: 31, checked: 25, reviewed: null, qualified: false, lead: 'none' },
  established: { siren: '917000011', created: 9_000, checked: 25, reviewed: null, qualified: true, lead: 'none', established: true },
  noProspect: { siren: '917000010', created: 31, checked: 25, reviewed: null, qualified: true, lead: null },
} satisfies Record<string, Case>

const SIRENS = Object.values(CASES).map((entry) => entry.siren)

let db: Client

function company(siren: string, createdOn: string): CreatedCompany {
  return {
    siren,
    siret: `${siren}00017`,
    name: `ENTREPRISE FICTIVE ${siren}`,
    legalCategory: '5499',
    activity: '43.22A',
    activityNomenclature: 'NAFRev2',
    diffusion: 'O',
    administrativeState: 'A',
    createdOn,
    address: { street: null, postalCode: '10000', city: 'TROYES', cityCode: '10387' },
  }
}

async function domainRow(domain: string) {
  const { rows } = await db.query<{ siren: string | null; registered_on: string | null; dns: string; read: boolean }>(
    `select siren, to_char(registered_on, 'YYYY-MM-DD') as registered_on, dns, read_at is not null as read from public.lead_domains where domain = $1`,
    [domain],
  )
  return rows[0]
}

async function companyRow(siren: string) {
  const { rows } = await db.query<{ reviewed_on: string | null; qualified: boolean }>(
    `select to_char(reviewed_on, 'YYYY-MM-DD') as reviewed_on, qualified_at is not null as qualified from public.lead_companies where siren = $1`,
    [siren],
  )
  return rows[0]
}

async function dueSirens(): Promise<string[]> {
  return (await companiesDueForReview(TODAY, '916999999', 1_000)).map((entry) => entry.siren).filter((siren) => SIRENS.includes(siren))
}

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  for (const entry of Object.values(CASES) as Case[]) {
    await (entry.established ? saveEstablished : saveCompanies)([company(entry.siren, ago(entry.created))])
    await db.query(
      `update public.lead_companies
          set domains_checked_at = ($2::date + time '11:00') at time zone 'Europe/Paris',
              reviewed_on = $3::date,
              qualified_at = case when $4 then now() end
        where siren = $1`,
      [entry.siren, ago(entry.checked), entry.reviewed === null ? null : ago(entry.reviewed), entry.qualified],
    )
    if (entry.lead === null) continue
    const domain = entry.lead === 'none' ? null : D(`site-${entry.siren}`)
    if (domain) {
      await saveCandidateDomains([{ domain, siren: entry.siren, dns: 'web' }])
      await saveReadings([{ domain, siteClass: entry.lead === 'none' ? null : entry.lead, siteUrl: `https://${domain}/`, sirensFound: [], email: null, emailPage: null, nameSeen: true, addressSeen: true }])
    }
    await db.query(
      `insert into public.leads (siren, domain, match, site_class, score, contact_from, contact_until)
       values ($1, $2, $3, $4, 70, '2026-11-21', '2026-12-18')`,
      [entry.siren, domain, domain ? 'indice' : null, entry.lead === 'none' ? 'aucun' : entry.lead],
    )
  }
})

afterAll(async () => {
  await db?.query('delete from public.leads where siren = any($1::text[])', [SIRENS])
  await db?.query(`delete from public.lead_domains where domain like '%.example-p3c.fr'`)
  await db?.query('delete from public.lead_companies where siren = any($1::text[])', [SIRENS])
  await db?.end()
})

describe('droits', () => {
  it('les trois fonctions ne s executent qu avec la cle de service', async () => {
    const functions = [
      'public.lead_reviews_due(date, text, integer)',
      'public.lead_review_companies(text[], date)',
      'public.lead_domains_save_candidates(jsonb)',
    ]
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

describe('les entreprises a revoir', () => {
  it('a J+30 puis a J+60, sans site, qualifiees, et au moins 14 jours apres le regard precedent', async () => {
    expect((await dueSirens()).sort()).toEqual([CASES.dueFirst.siren, CASES.construction.siren, CASES.dueSecond.siren].sort())
  })

  it('rend leur nom et leur ville, pour chercher leurs domaines', async () => {
    const due = await companiesDueForReview(TODAY, '916999999', 1_000)
    expect(due.find((entry) => entry.siren === CASES.dueFirst.siren)).toEqual({ siren: CASES.dueFirst.siren, name: `ENTREPRISE FICTIVE ${CASES.dueFirst.siren}`, city: 'TROYES' })
  })

  it('avance par SIREN apres le curseur', async () => {
    const after = await companiesDueForReview(TODAY, CASES.construction.siren, 1_000)
    expect(after.map((entry) => entry.siren).filter((siren) => SIRENS.includes(siren))).toEqual([CASES.dueSecond.siren])
  })
})

describe('la revue d un lot', () => {
  it('rend a la lecture les sites qui ne montraient rien, date la revue, remet a qualifier', async () => {
    const owner = CASES.construction.siren
    await saveCandidateDomains([
      { domain: D('mail-seulement'), siren: owner, dns: 'mail' },
      { domain: D('vrai-site'), siren: owner, dns: 'web' },
    ])
    await saveReadings([{ domain: D('vrai-site'), siteClass: 'correct', siteUrl: `https://${D('vrai-site')}/`, sirensFound: [], email: null, emailPage: null, nameSeen: false, addressSeen: false }])

    expect(await markCompaniesReviewed([owner], TODAY)).toBe(1)
    expect((await domainRow(D(`site-${owner}`))).read).toBe(false)
    expect((await domainRow(D('vrai-site'))).read).toBe(true)
    expect((await domainRow(D('mail-seulement'))).read).toBe(false)
    expect(await companyRow(owner)).toEqual({ reviewed_on: TODAY, qualified: false })

    // Requalifiee, elle n'est plus due avant la seconde revue.
    await db.query('update public.lead_companies set qualified_at = now() where siren = $1', [owner])
    expect(await dueSirens()).not.toContain(owner)
  })

  it('un lot vide ne touche rien', async () => {
    expect(await markCompaniesReviewed([], TODAY)).toBe(0)
  })
})

describe('les domaines candidats (036)', () => {
  it('un domaine d une entreprise le reste quand le nom d un homonyme le suggere, et son DNS est mis a jour', async () => {
    const [first, homonym] = [CASES.dueFirst.siren, CASES.tooYoung.siren]
    await saveCandidateDomains([{ domain: D('homonyme'), siren: first, dns: 'mail' }])
    await saveCandidateDomains([{ domain: D('homonyme'), siren: homonym, dns: 'web' }])
    expect(await domainRow(D('homonyme'))).toMatchObject({ siren: first, dns: 'web' })
  })

  it('un domaine AFNIC sans entreprise devient celui de la premiere qui le suggere, et garde son jour AFNIC', async () => {
    await saveListedDomains('1999-03-01', [{ domain: D('afnic'), dns: 'empty' }])
    await saveCandidateDomains([{ domain: D('afnic'), siren: CASES.dueFirst.siren, dns: 'web' }])
    expect(await domainRow(D('afnic'))).toMatchObject({ siren: CASES.dueFirst.siren, registered_on: '1999-03-01', dns: 'web' })
  })

  it('le meme domaine deux fois dans un lot ne fait pas echouer le lot', async () => {
    await saveCandidateDomains([
      { domain: D('double'), siren: CASES.dueFirst.siren, dns: 'web' },
      { domain: D('double'), siren: CASES.tooYoung.siren, dns: 'web' },
    ])
    expect(await domainRow(D('double'))).toBeDefined()
  })
})
