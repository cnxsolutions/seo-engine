// ─────────────────────────────────────────────────────────────────────────────
// P9a — the place of each prospect on Google Maps (migration 050), against the
// LOCAL Supabase: only the service key reaches it, the pass takes the prospects
// it can still write to, accountants first, retries what it could not read three
// times at most, and nobody for a week after Google asked who was there. Then,
// P9d (migration 054): the searches whose volume is to ask for.
//
// Fictitious companies 919000001… and `.example-p9.fr` names, deleted in afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { connect } from '../scripts/db-connect.mjs'
import { supabaseKeywordResearchStore } from '@/lib/keywords/store'
import { saveCompanies } from '@/lib/leads/companies'
import { saveCandidateDomains } from '@/lib/leads/domains'
import { readMessageQueue } from '@/lib/leads/messages'
import { saveReadings } from '@/lib/leads/sites'
import { leadsToPlace, saveStanding, standingsOf, type LeadToPlace, type NewStanding } from '@/lib/leads/standing-store'
import { demandOf, markAsked, volumesDue } from '@/lib/leads/volumes'
import { normalizeKeyword } from '@/src/core/domain/keywords/planner'

const TODAY = '2026-12-29'
const TOMORROW = '2026-12-30'

const CASES = {
  plumber: { siren: '919000001', activity: '43.22A', score: 70, email: true, until: '2027-01-20' },
  accountant: { siren: '919000019', activity: '69.20Z', score: 30, email: true, until: '2027-01-20' },
  noEmail: { siren: '919000027', activity: '43.22A', score: 90, email: false, until: '2027-01-20' },
  pastWindow: { siren: '919000035', activity: '43.22A', score: 90, email: true, until: '2026-12-01' },
  written: { siren: '919000043', activity: '43.22A', score: 90, email: true, until: '2027-01-20' },
} as const
type Case = keyof typeof CASES

const SIRENS = Object.values(CASES).map(({ siren }) => siren)
const domainOf = (siren: string) => `site-${siren}.example-p9.fr`
const COMPETITOR = { name: 'Alpha', rating: 4.9, reviews: null, website: 'https://alpha.test/', rank: 1 }
const ABSENT: NewStanding = { outcome: 'absent', trade: 'plombier', town: 'Brest', query: 'plombier Brest', rank: null, resultsRead: 40, own: null, competitor: COMPETITOR, leaders: [COMPETITOR, { ...COMPETITOR, website: null, rank: 2 }] }

let db: Client
const leadIds = new Map<Case, string>()

async function due(today = TODAY): Promise<Array<{ name: Case; lead: LeadToPlace }>> {
  const found = await leadsToPlace(today, 100)
  return found.flatMap((lead) => [...leadIds].filter(([, id]) => id === lead.leadId).map(([name]) => ({ name, lead })))
}
const dueNames = async (today = TODAY) => (await due(today)).map(({ name }) => name)
async function place(name: Case, standing: NewStanding, today = TODAY) {
  const lead = (await due(today)).find((entry) => entry.name === name)?.lead
  if (!lead) throw new Error(`${name} n'est pas a situer`)
  await saveStanding(lead, standing, today)
}

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  await saveCompanies(Object.values(CASES).map(({ siren, activity }) => ({
    siren, siret: `${siren}00017`, name: `ENTREPRISE FICTIVE ${siren}`, legalCategory: '5499', activity, activityNomenclature: 'NAFRev2',
    diffusion: 'O', administrativeState: 'A', createdOn: '2026-12-10', address: { street: null, postalCode: '29200', city: 'BREST', cityCode: '29019' },
  })))
  for (const [name, { siren, score, email, until }] of Object.entries(CASES) as Array<[Case, (typeof CASES)[Case]]>) {
    const domain = domainOf(siren)
    await saveCandidateDomains([{ domain, siren, dns: 'web' }])
    await saveReadings([{ domain, siteClass: 'faible', siteUrl: `https://${domain}/`, sirensFound: [siren], email: null, emailPage: null, nameSeen: true, addressSeen: null }])
    const { rows } = await db.query<{ id: string }>(
      `insert into public.leads (siren, domain, match, site_class, email, email_page, score, contact_from, contact_until)
       values ($1, $2, 'siren', 'faible', $3, $4, $5, '2026-11-25', $6) returning id`,
      [siren, domain, email ? `contact@${domain}` : null, email ? `https://${domain}/contact` : null, score, until],
    )
    leadIds.set(name, rows[0].id)
  }
  await db.query("insert into public.lead_messages (lead_id, step, status) values ($1, 1, 'ready'), ($2, 1, 'discarded')", [leadIds.get('plumber'), leadIds.get('written')])
})

// A town that does not exist: no volume of another test can be in its way.
const TOWN = 'Saint-Étienne-l’Essai'
const search = (trade: string): NewStanding => ({ ...ABSENT, trade, town: TOWN, query: `${trade} ${TOWN}` })
const metric = (keyword: string, volumeLow: number | null, volumeHigh: number | null) =>
  ({ keyword, volumeLow, volumeHigh, trend3m: null, trendYoy: null, competition: null, competitionIndex: null, bidLow: null, bidHigh: null })
const dueSearches = async (today = TODAY) => (await volumesDue(today, 100)).filter(({ query }) => query.endsWith(TOWN)).map(({ query }) => query)

afterEach(async () => {
  await db.query("delete from public.keyword_metrics where keyword_normalized like '%saint etienne l essai'")
  await db.query('delete from public.lead_standings where lead_id = any($1::uuid[])', [[...leadIds.values()]])
})

afterAll(async () => {
  if (!db) return
  await db.query('delete from public.leads where siren = any($1::text[])', [SIRENS])
  await db.query(`delete from public.lead_domains where domain like '%.example-p9.fr'`)
  await db.query('delete from public.lead_companies where siren = any($1::text[])', [SIRENS])
  await db.end()
})

describe('droits', () => {
  it('la table et les fonctions ne s ouvrent qu a la cle de service', async () => {
    const { rows } = await db.query(
      `select role, privilege from unnest(array['anon', 'authenticated']) as role,
              unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as privilege
        where has_table_privilege(role, 'public.lead_standings', privilege)`,
    )
    expect(rows).toEqual([])
    const rls = await db.query<{ relrowsecurity: boolean }>("select relrowsecurity from pg_class where oid = 'public.lead_standings'::regclass")
    expect(rls.rows[0].relrowsecurity).toBe(true)
    const execute = await db.query("select role from unnest(array['public', 'anon', 'authenticated']) as role cross join unnest(array['public.lead_standings_due(date, integer)', 'public.lead_volumes_due(date, integer)']) as fn where has_function_privilege(role, fn, 'EXECUTE')")
    expect(execute.rows).toEqual([])
  })
})

describe('les prospects a situer', () => {
  it('ceux a qui l on peut encore ecrire, les comptables d abord', async () => {
    expect(await dueNames()).toEqual(['accountant', 'plumber'])
  })

  it('un prospect situe ne l est plus, sauf s il change de site', async () => {
    await place('plumber', ABSENT)
    expect(await dueNames(TOMORROW)).toEqual(['accountant'])
    await db.query("update public.lead_standings set domain = 'ancien.example-p9.fr' where lead_id = $1", [leadIds.get('plumber')])
    expect(await due()).toMatchObject([{ name: 'accountant' }, { name: 'plumber', lead: { attempts: 0 } }])
  })

  it('une lecture ratee se retente le lendemain, trois fois en tout', async () => {
    await place('plumber', { outcome: 'unreadable' }, '2026-12-27')
    expect(await dueNames('2026-12-27')).toEqual(['accountant'])
    await place('plumber', { outcome: 'unreadable' }, '2026-12-28')
    await place('plumber', { outcome: 'unreadable' }, TODAY)
    expect(await dueNames(TOMORROW)).toEqual(['accountant'])
  })

  it('personne pendant sept jours apres une verification de Google', async () => {
    await place('plumber', { outcome: 'challenge' })
    expect(await dueNames('2027-01-04')).toEqual([])
    expect(await dueNames('2027-01-05')).toEqual(['accountant', 'plumber'])
  })
})

describe('ce qui est garde', () => {
  it('se retrouve dans la file de l operateur', async () => {
    await place('plumber', ABSENT)
    const { items } = await readMessageQueue('ready', 1)
    const item = items.find(({ leadId }) => leadId === leadIds.get('plumber'))
    expect(item?.standing).toEqual({ ...ABSENT, searchKey: 'plombier brest', readOn: TODAY })
  })

  it('se relit pour l audit, sauf si le prospect a change de site ; une place d avant P9b n a pas les trois premiers (052)', async () => {
    await place('plumber', ABSENT)
    const leadId = leadIds.get('plumber') as string
    const domain = domainOf(CASES.plumber.siren)
    expect(await standingsOf([{ leadId, domain }])).toEqual(new Map([[leadId, { ...ABSENT, searchKey: 'plombier brest', readOn: TODAY }]]))
    expect(await standingsOf([{ leadId, domain: 'autre.example-p9.fr' }])).toEqual(new Map())
    await db.query('update public.lead_standings set leaders = null where lead_id = $1', [leadId])
    expect((await standingsOf([{ leadId, domain }])).get(leadId)?.leaders).toEqual([])
  })

  it('la base refuse une place sans rang, et une recherche sans metier', async () => {
    await expect(place('plumber', { ...ABSENT, outcome: 'ranked' })).rejects.toThrow(/lead_standings_rank/)
    await expect(place('plumber', { outcome: 'absent' })).rejects.toThrow(/lead_standings_searched/)
  })
})

describe('le volume de sa recherche (054)', () => {
  it('se demande une fois par recherche, les comptables d abord, puis sept jours plus tard sans reponse', async () => {
    await place('plumber', search('plombier'))
    await place('accountant', search('expert-comptable'))
    expect(await dueSearches()).toEqual([`expert-comptable ${TOWN}`, `plombier ${TOWN}`])

    await markAsked([normalizeKeyword(`plombier ${TOWN}`)], TODAY)
    expect(await dueSearches(TOMORROW)).toEqual([`expert-comptable ${TOWN}`])
    expect(await dueSearches('2027-01-05')).toEqual([`expert-comptable ${TOWN}`, `plombier ${TOWN}`])
  })

  it('deux prospects, une recherche ; sans recherche faite, rien', async () => {
    await place('plumber', search('plombier'))
    await place('accountant', search('plombier'))
    expect(await dueSearches()).toEqual([`plombier ${TOWN}`])
    await db.query('delete from public.lead_standings where lead_id = any($1::uuid[])', [[...leadIds.values()]])
    await place('plumber', { ...search('plombier'), outcome: 'unreadable' })
    await place('accountant', { outcome: 'online' })
    expect(await dueSearches()).toEqual([])
  })

  it('une reponse de Google suffit, meme sans chiffre ; seul un chiffre se lit', async () => {
    await place('plumber', search('plombier'))
    await place('accountant', search('expert-comptable'))
    // Google rend le mot-cle sans accent ni tiret : c'est le meme.
    await supabaseKeywordResearchStore.saveMetrics([metric('expert comptable saint etienne l essai', 100, 1_000), metric(`plombier ${TOWN}`, null, null)], new Date('2026-12-29T18:30:00Z'))
    expect(await dueSearches()).toEqual([])
    expect(await demandOf(['expert comptable saint etienne l essai', 'plombier saint etienne l essai'])).toEqual(
      new Map([['expert comptable saint etienne l essai', { low: 100, high: 1_000, readOn: TODAY }]]),
    )
  })

  it('une place relue redemande son volume', async () => {
    await place('plumber', search('plombier'))
    await markAsked([normalizeKeyword(`plombier ${TOWN}`)], TODAY)
    await db.query("update public.lead_standings set domain = 'ancien.example-p9.fr' where lead_id = $1", [leadIds.get('plumber')])
    await place('plumber', search('plombier'))
    expect(await dueSearches()).toEqual([`plombier ${TOWN}`])
  })

  it('la migration ecrit la recherche des places deja lues comme le code l ecrit', async () => {
    await place('plumber', search('électricien'))
    const keyOf = async () => (await db.query<{ search_key: string }>('select search_key from public.lead_standings where lead_id = $1', [leadIds.get('plumber')])).rows[0].search_key
    const written = await keyOf()
    expect(written).toBe('electricien saint etienne l essai')
    await db.query('update public.lead_standings set search_key = null where lead_id = $1', [leadIds.get('plumber')])
    await db.query(readFileSync('src/adapters/infrastructure/database/migrations/054_lead_volumes.sql', 'utf8'))
    expect(await keyOf()).toBe(written)
  })
})
