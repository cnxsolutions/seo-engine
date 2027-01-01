// ─────────────────────────────────────────────────────────────────────────────
// P9a — the place of each prospect on Google Maps (migration 050), against the
// LOCAL Supabase: only the service key reaches it, the pass takes the prospects
// it can still write to, accountants first, retries what it could not read three
// times at most, and nobody for a week after Google asked who was there. Then,
// P9d (migration 054): the searches whose volume is to ask for. And P9f (migration
// 056): the three queues, a site read, a town searched on Maps, a shop on Google.
//
// Fictitious companies 919000001… and `.example-p9.fr` names, deleted in afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { connect } from '../scripts/db-connect.mjs'
import { supabaseKeywordResearchStore } from '@/lib/keywords/store'
import { saveAudits } from '@/lib/leads/audits'
import { saveCompanies } from '@/lib/leads/companies'
import { saveCandidateDomains } from '@/lib/leads/domains'
import { readMessageQueue } from '@/lib/leads/messages'
import { saveReadings } from '@/lib/leads/sites'
import { leadsToPlace, leadsToRead, saveStanding, shopsToSearch, standingsOf, type NewStanding, type QueuedLead } from '@/lib/leads/standing-store'
import { demandOf, markAsked, volumesDue } from '@/lib/leads/volumes'
import { normalizeKeyword } from '@/src/core/domain/keywords/planner'
import { buildReport, type SiteObservation } from '@/src/core/domain/leads/audit'
import { newLeadToken } from '@/lib/leads/links'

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
const SORTED: NewStanding = { outcome: 'waiting', audience: 'local', trade: 'plombier', town: 'Brest' }
const SHOP: NewStanding = { outcome: 'waiting', audience: 'shop', products: ['laque satinée', 'laque mate'] }
const ABSENT: NewStanding = { outcome: 'absent', audience: 'local', trade: 'plombier', town: 'Brest', query: 'plombier Brest', rank: null, resultsRead: 40, own: null, competitor: COMPETITOR, leaders: [COMPETITOR, { ...COMPETITOR, website: null, rank: 2 }] }

let db: Client
const leadIds = new Map<Case, string>()

type Queue = (today: string, limit: number) => Promise<QueuedLead[]>
async function due(today = TODAY, queue: Queue = leadsToRead): Promise<Array<{ name: Case; lead: QueuedLead }>> {
  const found = await queue(today, 500)
  return found.flatMap((lead) => [...leadIds].filter(([, id]) => id === lead.leadId).map(([name]) => ({ name, lead })))
}
const dueNames = async (today = TODAY, queue: Queue = leadsToRead) => (await due(today, queue)).map(({ name }) => name)
async function place(name: Case, standing: NewStanding, today = TODAY, queue: Queue = leadsToRead) {
  const lead = (await due(today, queue)).find((entry) => entry.name === name)?.lead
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
    const execute = await db.query("select role from unnest(array['public', 'anon', 'authenticated']) as role cross join unnest(array['public.lead_standings_due(date, integer)', 'public.lead_volumes_due(date, integer)', 'public.lead_standings_queue(text, date, integer)']) as fn where has_function_privilege(role, fn, 'EXECUTE')")
    expect(execute.rows).toEqual([])
  })
})

describe('les sites a lire', () => {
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

  it('un « online » d avant se relit : c est peut-etre une boutique ; rien d autre d avant (056)', async () => {
    await place('plumber', { outcome: 'online' })
    await place('accountant', { outcome: 'no_trade' })
    expect(await dueNames(TOMORROW)).toEqual(['plumber'])
    await place('plumber', { outcome: 'online', audience: 'online' }, TOMORROW)
    expect(await dueNames('2026-12-31')).toEqual([])
  })
})

describe('la file de Google Maps (056)', () => {
  it('seulement les metiers d une ville deja lus, avec ce que leur site a dit', async () => {
    expect(await dueNames(TODAY, leadsToPlace)).toEqual([])
    await place('plumber', SORTED)
    await place('accountant', { ...SORTED, trade: 'expert-comptable' })
    expect(await due(TODAY, leadsToPlace)).toMatchObject([
      { name: 'accountant', lead: { trade: 'expert-comptable', town: 'Brest', attempts: 0 } },
      { name: 'plumber', lead: { trade: 'plombier', attempts: 0 } },
    ])
    expect(await dueNames(TODAY, shopsToSearch)).toEqual([])
    expect(await dueNames()).toEqual([])
  })

  it('une recherche ratee se retente le lendemain, trois fois en tout, sans relire ce que le site vend', async () => {
    await place('plumber', SORTED, '2026-12-26')
    for (const day of ['2026-12-26', '2026-12-27', '2026-12-28']) {
      await place('plumber', { ...SORTED, outcome: 'unreadable' }, day, leadsToPlace)
      expect(await dueNames(day, leadsToPlace)).toEqual([])
    }
    expect(await dueNames(TODAY, leadsToPlace)).toEqual([])
    expect(await dueNames()).toEqual(['accountant'])
  })

  it('personne pendant sept jours apres une verification de Google ; les sites et les boutiques continuent', async () => {
    await place('plumber', SORTED)
    await place('plumber', { ...SORTED, outcome: 'challenge' }, TODAY, leadsToPlace)
    await place('accountant', SORTED)
    expect(await dueNames('2027-01-04', leadsToPlace)).toEqual([])
    expect(await dueNames('2027-01-05', leadsToPlace)).toEqual(['accountant', 'plumber'])
    await db.query('delete from public.lead_standings where lead_id = $1', [leadIds.get('accountant')])
    expect(await dueNames('2027-01-04')).toEqual(['accountant'])
    await place('accountant', SHOP, '2027-01-04')
    expect(await dueNames('2027-01-04', shopsToSearch)).toEqual(['accountant'])
  })
})

describe('la file des boutiques (056)', () => {
  const OBSERVED: SiteObservation = {
    state: 'open', announcement: null, siteUrl: `https://${domainOf(CASES.plumber.siren)}/`, https: true, responseMs: 300, title: 'Laques', titleSaysMore: true, metaDescription: '',
    wordCount: 400, internalPages: 9, sitemapPages: 9, hasViewport: true, robotsNoindex: false, phoneTappable: null,
  }
  const audited = (site: SiteObservation) =>
    saveAudits([{ leadId: leadIds.get('plumber') as string, domain: domainOf(CASES.plumber.siren), token: newLeadToken(), unsubscribeToken: newLeadToken(), report: buildReport(site, TODAY) }])
  const PAGE = { known: false, ai: 'cites' as const, holders: [], rival: { rank: 2, host: 'couleurs.test', url: 'https://couleurs.test/laque', kind: 'specialist' as const } }
  const UNLISTED: NewStanding = { ...SHOP, outcome: 'unlisted', query: 'laque satinée', resultsRead: 9, google: PAGE }

  it('la fenetre qui se ferme d abord passe devant, meme devant un comptable', async () => {
    await place('plumber', SHOP)
    await place('accountant', SHOP)
    await db.query("update public.leads set contact_until = '2027-01-08' where id = $1", [leadIds.get('plumber')])
    expect(await due(TODAY, shopsToSearch)).toMatchObject([{ name: 'plumber', lead: { products: ['laque satinée', 'laque mate'] } }, { name: 'accountant' }])
    await db.query("update public.leads set contact_until = '2027-01-20' where id = $1", [leadIds.get('plumber')])
    expect(await dueNames(TODAY, leadsToPlace)).toEqual([])
  })

  it('cherchee, elle quitte la file, se relit telle quelle, et son volume se demande (057)', async () => {
    await place('plumber', SHOP)
    await place('plumber', UNLISTED, TODAY, shopsToSearch)
    expect(await dueNames(TOMORROW, shopsToSearch)).toEqual([])
    const leadId = leadIds.get('plumber') as string
    const read = (await standingsOf([{ leadId, domain: domainOf(CASES.plumber.siren) }])).get(leadId)
    expect(read).toMatchObject({ outcome: 'unlisted', audience: 'shop', products: ['laque satinée', 'laque mate'], query: 'laque satinée', google: PAGE, readOn: TODAY })
    expect((await volumesDue(TODAY, 100)).map(({ query }) => query)).toContain('laque satinée')
    expect((await volumesDue(TODAY, 100)).map(({ query }) => query)).not.toContain('laque mate')
  })

  it('un site en preparation ne se cherche pas (B8)', async () => {
    await place('plumber', SHOP)
    await audited({ ...OBSERVED, state: 'announced', announcement: 'bientôt en ligne' })
    expect(await dueNames(TODAY, shopsToSearch)).toEqual([])
    await audited(OBSERVED)
    expect(await dueNames(TODAY, shopsToSearch)).toEqual(['plumber'])
  })

  it('un produit que Google ne propose pas se redemande deux fois, une precommande jamais', async () => {
    await place('plumber', SHOP, '2026-12-27')
    await place('plumber', { ...SHOP, outcome: 'no_demand' }, '2026-12-27', shopsToSearch)
    expect(await dueNames('2026-12-28', shopsToSearch)).toEqual(['plumber'])
    await place('accountant', { ...SHOP, outcome: 'preorder' }, '2026-12-27')
    expect(await dueNames(TODAY, shopsToSearch)).toEqual(['plumber'])
  })

  it('la base refuse une boutique cherchee sans page, et une attente sans rien a chercher', async () => {
    await expect(place('plumber', { ...UNLISTED, google: undefined })).rejects.toThrow(/lead_standings_shop_searched/)
    await expect(place('plumber', { ...UNLISTED, outcome: 'listed' })).rejects.toThrow(/lead_standings_rank/)
    await expect(place('plumber', { outcome: 'waiting', audience: 'shop', products: [] })).rejects.toThrow(/lead_standings_waiting/)
    await expect(place('plumber', { outcome: 'waiting', audience: 'local', trade: 'plombier' })).rejects.toThrow(/lead_standings_waiting/)
  })
})

describe('ce qui est garde', () => {
  it('se retrouve dans la file de l operateur', async () => {
    await place('plumber', ABSENT)
    const { items } = await readMessageQueue('ready', 1)
    const item = items.find(({ leadId }) => leadId === leadIds.get('plumber'))
    expect(item?.standing).toEqual({ ...ABSENT, products: [], google: null, searchKey: 'plombier brest', readOn: TODAY })
  })

  it('se relit pour l audit, sauf si le prospect a change de site ; une place d avant P9b n a pas les trois premiers (052)', async () => {
    await place('plumber', ABSENT)
    const leadId = leadIds.get('plumber') as string
    const domain = domainOf(CASES.plumber.siren)
    expect(await standingsOf([{ leadId, domain }])).toEqual(new Map([[leadId, { ...ABSENT, products: [], google: null, searchKey: 'plombier brest', readOn: TODAY }]]))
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
    // Annulee ensuite : rejouee seule, elle remettrait les deux fonctions d'avant la 057.
    await db.query('begin')
    try {
      await db.query('update public.lead_standings set search_key = null where lead_id = $1', [leadIds.get('plumber')])
      await db.query(readFileSync('src/adapters/infrastructure/database/migrations/054_lead_volumes.sql', 'utf8'))
      expect(await keyOf()).toBe(written)
    } finally {
      await db.query('rollback')
    }
  })
})
