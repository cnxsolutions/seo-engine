// ─────────────────────────────────────────────────────────────────────────────
// P6 — the tracking, the automatic segments and the purge (migration 039),
// against the LOCAL Supabase: only the service key reaches the segments and the
// functions; every activity and every département falls in a group the console
// can name; a company is counted once, at its furthest status; a client or a
// refusal stops the sequence like an answer; a segment goes automatic only on
// figures that prove it, validates only prospects proved by their SIREN (R5),
// and goes back to the operator at its first complaint; the purge erases what
// had no contact for three years, keeps the clients, and hands a shared domain
// over before erasing its first owner.
//
// Fictitious companies 919000…, `.example-p6.fr` names, in Corsica and in
// Guadeloupe: segments no other test touches. Everything is deleted in afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Client } from 'pg'
import { connect } from '../scripts/db-connect.mjs'
import { saveAudits } from '@/lib/leads/audits'
import { ACTIVITY_GROUP_LABELS, REGION_LABELS } from '@/lib/leads/labels'
import { newLeadToken } from '@/lib/leads/links'
import { markOutcome, readMessageQueue } from '@/lib/leads/messages'
import { autoValidate, guardSegments, purgeProspects, readRates, readSegments, startSegment, stopSegment } from '@/lib/leads/tracking'
import { buildReport, type SiteObservation } from '@/src/core/domain/leads/audit'
import { BEHIND } from '@/src/core/domain/leads/audit.fixture'
import { ACTIVITY_GROUPS, REGIONS } from '@/src/core/domain/leads/tracking'

vi.mock('@/lib/settings/values', async (original) => ({
  ...(await original<typeof import('@/lib/settings/values')>()),
  prospectSignature: async () => ({ name: 'Camille', phone: '01 23 45 67 89', dial: '+33123456789' }),
}))

const STARTED = new Date().toISOString()
const SINCE = new Date(Date.now() - 86_400_000).toISOString()
const D = (name: string) => `${name}.example-p6.fr`
const TODAY = '2026-12-21'

/** The tracked companies: teaching in Corsica (`2A004`), one per status. */
const T = {
  spotted: '919000001',
  qualified: '919000002',
  viewed: '919000003',
  client: '919000004',
  complained: '919000005',
  autoProven: '919000006',
  autoHint: '919000007',
} as const

/** The purge: old companies (four years), and one recent that shares a domain. */
const P = {
  silent: '919000011',
  recentSend: '919000012',
  oldClient: '919000013',
  firstOwner: '919000014',
  sharer: '919000015',
  oldOpposed: '919000016',
} as const

/** Twenty farms in Guadeloupe, each with an e-mail sent: a segment that may go automatic. */
const FARMS = Array.from({ length: 20 }, (_, i) => `9190001${String(i).padStart(2, '0')}`)

const OBSERVATION: SiteObservation = {
  state: 'open', announcement: null,
  siteUrl: 'https://site.example-p6.fr/',
  https: false,
  responseMs: 800,
  title: 'Accueil',
  titleSaysMore: false,
  metaDescription: '',
  wordCount: 150,
  internalPages: 2,
  sitemapPages: null,
  hasViewport: true,
  robotsNoindex: false,
  phoneTappable: null,
}

let db: Client
const leadIds = new Map<string, string>()

interface CompanyFixture {
  siren: string
  activity: string
  cityCode: string
  postalCode: string
  createdAt?: string
}

async function company({ siren, activity, cityCode, postalCode, createdAt }: CompanyFixture) {
  await db.query(
    `insert into public.lead_companies (siren, siret, name, legal_category, activity, activity_nomenclature,
                                        postal_code, city, city_code, created_on, created_at)
     values ($1, $1 || '00017', 'ENTREPRISE FICTIVE ' || $1, '5499', $2, 'NAFRev2', $3, 'VILLE', $4,
             coalesce($5::timestamptz, now())::date, coalesce($5::timestamptz, now()))`,
    [siren, activity, postalCode, cityCode, createdAt ?? null],
  )
}

interface LeadFixture {
  siren: string
  domain?: string | null
  match?: 'siren' | 'indice'
  email?: boolean
  opposed?: string | null
}

async function lead({ siren, domain = D(`site-${siren}`), match = 'siren', email = true, opposed = null }: LeadFixture): Promise<string> {
  if (domain) {
    await db.query(
      `insert into public.lead_domains (domain, siren, dns) values ($1, $2, 'web') on conflict (domain) do nothing`,
      [domain, siren],
    )
  }
  const address = email && domain && !opposed ? `contact@${domain}` : null
  const { rows } = await db.query<{ id: string }>(
    `insert into public.leads (siren, domain, match, site_class, email, email_page, score, contact_from, contact_until, opposed_at)
     values ($1, $2, $3, 'faible', $4, $5, 70, '2026-12-10', '2027-01-05', $6) returning id`,
    [siren, domain, domain ? match : null, address, address ? `https://${domain}/contact` : null, opposed],
  )
  leadIds.set(siren, rows[0].id)
  return rows[0].id
}

interface SentFixture {
  leadId: string
  step?: 1 | 2
  outcome?: string | null
  at?: string | null
}

/** A message already sent, rendered as P5 freezes it. */
async function sent({ leadId, step = 1, outcome = null, at = null }: SentFixture): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `insert into public.lead_messages (lead_id, step, status, outcome, outcome_at, domain, subject, html, body_text,
                                       headers, validated_at, sent_at, created_at)
     values ($1, $2, 'sent', $3, case when $3::text is null then null else coalesce($4::timestamptz, now()) end,
             'site.example-p6.fr', 'Objet', '<p>Bonjour</p>', 'Bonjour', '{}'::jsonb,
             coalesce($4::timestamptz, now()), coalesce($4::timestamptz, now()), coalesce($4::timestamptz, now()))
     returning id`,
    [leadId, step, outcome, at],
  )
  return rows[0].id
}

async function ready(leadId: string, step: 1 | 2 = 1): Promise<string> {
  const { rows } = await db.query<{ id: string }>('insert into public.lead_messages (lead_id, step) values ($1, $2) returning id', [leadId, step])
  return rows[0].id
}

async function audit(siren: string) {
  const domain = D(`site-${siren}`)
  await saveAudits([
    {
      leadId: leadIds.get(siren) as string,
      domain,
      token: newLeadToken(),
      unsubscribeToken: newLeadToken(),
      report: buildReport({ ...OBSERVATION, siteUrl: `https://${domain}/` }, TODAY, BEHIND),
    },
  ])
}

async function statuses(sirens: readonly string[]): Promise<Record<string, string>> {
  const { rows } = await db.query<{ siren: string; status: string }>(
    'select siren, status from public.lead_company_facts($1) where siren = any($2::text[])',
    [SINCE, sirens],
  )
  return Object.fromEntries(rows.map((row) => [row.siren, row.status]))
}

const ALL = [...Object.values(T), ...Object.values(P), ...FARMS]
const FOUR_YEARS_AGO = new Date(Date.now() - 4 * 365 * 86_400_000).toISOString()
const ONE_YEAR_AGO = new Date(Date.now() - 365 * 86_400_000).toISOString()

const messageIds = new Map<string, string>()

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  // Segments left open by an interrupted run of this file would change every figure below.
  await db.query("update public.lead_auto_segments set ended_at = now(), end_reason = 'manual' where ended_at is null and region in ('94', '01')")

  const corsica = { activity: '85.59A', cityCode: '2A004', postalCode: '20000' }
  for (const siren of Object.values(T)) await company({ siren, ...corsica })

  await lead({ siren: T.qualified })

  await lead({ siren: T.viewed })
  await audit(T.viewed)
  await db.query('update public.lead_audits set viewed_at = now() where lead_id = $1', [leadIds.get(T.viewed)])
  await sent({ leadId: leadIds.get(T.viewed) as string })

  const clientLead = await lead({ siren: T.client })
  messageIds.set('client', await sent({ leadId: clientLead, outcome: 'replied' }))
  messageIds.set('clientReminder', await ready(clientLead, 2))

  const complainedLead = await lead({ siren: T.complained, opposed: STARTED })
  await sent({ leadId: complainedLead, outcome: 'complained' })

  for (const [siren, match] of [[T.autoProven, 'siren'], [T.autoHint, 'indice']] as const) {
    const id = await lead({ siren, match })
    await audit(siren)
    messageIds.set(siren, await ready(id))
  }

  // Twenty farms in Guadeloupe (`97105`), each sent an e-mail without trouble.
  for (const siren of FARMS) {
    await company({ siren, activity: '01.11Z', cityCode: '97105', postalCode: '97100' })
    await sent({ leadId: await lead({ siren, domain: null, email: false }) })
  }

  // The purge: four years old, apart from the sharer, collected today.
  const aube = { activity: '43.22A', cityCode: '10387', postalCode: '10000' }
  for (const siren of [P.silent, P.recentSend, P.oldClient, P.firstOwner, P.oldOpposed]) {
    await company({ siren, ...aube, createdAt: FOUR_YEARS_AGO })
  }
  await company({ siren: P.sharer, ...aube })
  await lead({ siren: P.silent })
  await sent({ leadId: await lead({ siren: P.recentSend }), at: ONE_YEAR_AGO })
  await sent({ leadId: await lead({ siren: P.oldClient }), outcome: 'client', at: FOUR_YEARS_AGO })
  // A site that shows both numbers: the first owner's domain also carries the sharer's prospect.
  const shared = D(`site-${P.firstOwner}`)
  await lead({ siren: P.firstOwner, domain: shared })
  await lead({ siren: P.sharer, domain: shared })
  await lead({ siren: P.oldOpposed, opposed: FOUR_YEARS_AGO })
})

afterAll(async () => {
  if (!db) return
  await db.query("delete from public.lead_auto_segments where region in ('94', '01') and started_at >= $1", [STARTED])
  await db.query('delete from public.leads where siren = any($1::text[])', [ALL])
  await db.query(`delete from public.lead_domains where domain like '%.example-p6.fr'`)
  await db.query('delete from public.lead_companies where siren = any($1::text[])', [ALL])
  await db.end()
})

describe('droits', () => {
  it('les segments automatiques ne se lisent ni ne s ecrivent qu avec la cle de service', async () => {
    const { rows } = await db.query<{ role: string; privilege: string }>(
      `select role, privilege
         from unnest(array['anon', 'authenticated']) as role,
              unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as privilege
        where has_table_privilege(role, 'public.lead_auto_segments', privilege)`,
    )
    expect(rows).toEqual([])
    const rls = await db.query<{ relrowsecurity: boolean }>("select relrowsecurity from pg_class where oid = 'public.lead_auto_segments'::regclass")
    expect(rls.rows[0].relrowsecurity).toBe(true)
  })

  it('les fonctions ne s executent qu avec la cle de service', async () => {
    const functions = [
      'public.lead_activity_group(text)',
      'public.lead_region(text, text)',
      'public.lead_company_facts(timestamptz)',
      'public.lead_status_counts(timestamptz)',
      'public.lead_rates(text, timestamptz)',
      'public.lead_segments(timestamptz, boolean, integer, integer)',
      'public.lead_auto_ready(integer)',
      'public.lead_purge(timestamptz, integer)',
      'public.lead_sending_figures(timestamptz)',
      'public.lead_message_queue(text, integer, integer)',
    ]
    const { rows } = await db.query<{ fn: string }>(
      `select fn from unnest($1::text[]) as fn, unnest(array['public', 'anon', 'authenticated']) as role
        where has_function_privilege(role, fn, 'EXECUTE')`,
      [functions],
    )
    expect(rows).toEqual([])
  })
})

describe('les regroupements (039)', () => {
  it('chaque division NAF tombe dans un groupe que la console sait nommer', async () => {
    const { rows } = await db.query<{ code: string; grp: string }>(
      `select code, public.lead_activity_group(code) as grp
         from (select lpad(d::text, 2, '0') || '.00Z' as code from generate_series(0, 99) as d
               union all select null union all select 'illisible') as codes`,
    )
    for (const { code, grp } of rows) {
      expect(ACTIVITY_GROUPS, String(code)).toContain(grp)
      expect(ACTIVITY_GROUP_LABELS[grp as keyof typeof ACTIVITY_GROUP_LABELS], grp).toBeTruthy()
    }
    const pick = (code: string | null) => rows.find((row) => row.code === code)?.grp
    expect(pick('43.00Z')).toBe('btp')
    expect(pick('56.00Z')).toBe('hotellerie')
    expect(pick('85.00Z')).toBe('enseignement')
    expect(pick(null)).toBe('autre')
  })

  it('chaque departement tombe dans sa region, et rien de metropolitain dans « autre »', async () => {
    const departments = [
      ...Array.from({ length: 95 }, (_, i) => String(i + 1).padStart(2, '0')).filter((code) => code !== '20'),
      '2A',
      '2B',
    ]
    const { rows } = await db.query<{ dep: string; region: string }>(
      `select dep, public.lead_region(dep || '001', null) as region from unnest($1::text[]) as dep`,
      [departments],
    )
    expect(rows).toHaveLength(96)
    for (const { dep, region } of rows) {
      expect(REGIONS, dep).toContain(region)
      expect(region, dep).not.toBe('autre')
      expect(REGION_LABELS[region as keyof typeof REGION_LABELS], region).toBeTruthy()
    }
    const cases: [string | null, string | null, string][] = [
      ['75056', null, '11'],
      ['2A004', null, '94'],
      ['2B033', null, '94'],
      ['97105', null, '01'],
      ['97411', null, '04'],
      ['97611', null, '06'],
      ['97501', null, 'autre'],
      [null, '20000', '94'],
      [null, '20200', '94'],
      [null, '97400', '04'],
      [null, '10000', '44'],
      [null, null, 'autre'],
    ]
    for (const [cityCode, postalCode, region] of cases) {
      const { rows: one } = await db.query<{ region: string }>('select public.lead_region($1, $2) as region', [cityCode, postalCode])
      expect(one[0].region, `${cityCode} ${postalCode}`).toBe(region)
    }
  })
})

describe('le statut de chaque entreprise (SUIV-1)', () => {
  it('une entreprise compte une fois, a son statut le plus avance', async () => {
    expect(await statuses(Object.values(T))).toEqual({
      [T.spotted]: 'spotted',
      [T.qualified]: 'qualified',
      [T.viewed]: 'viewed',
      [T.client]: 'replied',
      [T.complained]: 'opposed',
      [T.autoProven]: 'ready',
      [T.autoHint]: 'ready',
    })
  })

  it('la file des envoyes dit quand l audit a ete consulte', async () => {
    // The twenty farms, sent later, come first: read every page.
    const first = await readMessageQueue('sent', 1)
    const items = [...first.items]
    for (let page = 2; page <= first.lastPage; page++) items.push(...(await readMessageQueue('sent', page)).items)
    const viewed = items.find((item) => item.leadId === leadIds.get(T.viewed))
    expect(viewed?.auditViewedAt).toBeTruthy()
  })
})

describe('« devenu client » et « a refuse » (SUIV-4, R7)', () => {
  it('un client suit une reponse, et la relance en attente expire', async () => {
    expect(await markOutcome(messageIds.get('client') as string, 'client')).toEqual({ kind: 'done', status: 'sent' })
    const { rows } = await db.query<{ status: string }>('select status from public.lead_messages where id = $1', [messageIds.get('clientReminder')])
    expect(rows[0].status).toBe('expired')
    expect((await statuses([T.client]))[T.client]).toBe('client')
  })

  it('une reponse ne remplace pas un client, ni un refus un client', async () => {
    expect(await markOutcome(messageIds.get('client') as string, 'replied')).toEqual({ kind: 'changed' })
    expect(await markOutcome(messageIds.get('client') as string, 'declined')).toEqual({ kind: 'changed' })
  })

  it('la nuit ne prepare aucune relance pour un client', async () => {
    await db.query('select * from public.lead_prepare_messages($1)', [TODAY])
    const { rows } = await db.query<{ status: string }>(
      "select status from public.lead_messages where lead_id = $1 and step = 2",
      [leadIds.get(T.client)],
    )
    expect(rows.map((row) => row.status)).toEqual(['expired'])
  })
})

describe('les taux (SUIV-2)', () => {
  it('par region : les entreprises, puis ce qui est arrive a celles qui ont recu un e-mail', async () => {
    const corsica = (await readRates('region', SINCE)).find((row) => row.key === '94')
    expect(corsica?.figures).toEqual({
      companies: 7,
      withEmail: 6,
      sent: 3,
      viewed: 1,
      replied: 1,
      clients: 1,
      complaints: 1,
      bounced: 0,
    })
  })

  it('par activite et par source, les memes entreprises', async () => {
    const teaching = (await readRates('activity', SINCE)).find((row) => row.key === 'enseignement')
    expect(teaching?.figures.companies).toBe(7)
    const sources = await readRates('source', SINCE)
    expect(sources.every((row) => ['afnic', 'nom', 'aucun'].includes(row.key))).toBe(true)
  })
})

describe('l envoi automatique par segment (SUIV-3)', () => {
  it('un segment sans assez d envois, ou avec une plainte, ne passe pas en automatique', async () => {
    expect(await startSegment('enseignement', '94')).toEqual({ kind: 'not_eligible' })
    const { rows } = await readSegments(1)
    const teaching = rows.find((row) => row.activityGroup === 'enseignement' && row.region === '94')
    expect(teaching).toMatchObject({ autoSince: null, eligible: false, trouble: 'complaints' })
  })

  it('vingt envois sans plainte ni rebond le permettent, une fois', async () => {
    expect(await startSegment('agriculture', '01')).toEqual({ kind: 'done' })
    expect(await startSegment('agriculture', '01')).toEqual({ kind: 'unchanged' })
    const { rows } = await readSegments(1)
    expect(rows[0]).toMatchObject({ activityGroup: 'agriculture', region: '01', eligible: true })
    expect(rows[0].autoSince).not.toBeNull()
    expect(await stopSegment('agriculture', '01', 'manual')).toBe(true)
    expect(await stopSegment('agriculture', '01', 'manual')).toBe(false)
  })

  it('un segment automatique ne valide que les prospects prouves par leur numero (R5)', async () => {
    // Forced open: its figures would not allow it, the guard below sends it back.
    await db.query("insert into public.lead_auto_segments (activity_group, region) values ('enseignement', '94')")
    expect(await autoValidate()).toEqual({ validated: 1, refused: 0 })
    const { rows } = await db.query<{ id: string; status: string; validated_by: string | null }>(
      'select id, status, validated_by from public.lead_messages where id = any($1::uuid[])',
      [[messageIds.get(T.autoProven), messageIds.get(T.autoHint)]],
    )
    const byId = Object.fromEntries(rows.map((row) => [row.id, row]))
    expect(byId[messageIds.get(T.autoProven) as string]).toMatchObject({ status: 'validated', validated_by: 'segment' })
    expect(byId[messageIds.get(T.autoHint) as string]).toMatchObject({ status: 'ready', validated_by: null })
  })

  it('une plainte le repasse en validation manuelle', async () => {
    const stopped = await guardSegments()
    expect(stopped).toContainEqual({ activityGroup: 'enseignement', region: '94', reason: 'complaints' })
    const { rows } = await db.query<{ end_reason: string }>(
      "select end_reason from public.lead_auto_segments where activity_group = 'enseignement' and region = '94' and started_at >= $1",
      [STARTED],
    )
    expect(rows.map((row) => row.end_reason)).toEqual(['complaints'])
  })
})

describe('la purge (RGPD-3, R11)', () => {
  it('efface ce qui n a eu aucun contact depuis trois ans, garde le reste', async () => {
    expect(await purgeProspects()).toBeGreaterThanOrEqual(3)
    const { rows } = await db.query<{ siren: string }>(
      'select siren from public.lead_companies where siren = any($1::text[]) order by siren',
      [Object.values(P)],
    )
    expect(rows.map((row) => row.siren)).toEqual([P.recentSend, P.oldClient, P.sharer])
  })

  it('un domaine partage passe a l entreprise qui reste, avec son prospect', async () => {
    const shared = D(`site-${P.firstOwner}`)
    const { rows } = await db.query<{ siren: string }>('select siren from public.lead_domains where domain = $1', [shared])
    expect(rows[0].siren).toBe(P.sharer)
    const prospect = await db.query<{ domain: string }>('select domain from public.leads where siren = $1', [P.sharer])
    expect(prospect.rows[0].domain).toBe(shared)
  })

  it('une seconde nuit n efface plus rien des notres', async () => {
    await purgeProspects()
    const { rows } = await db.query<{ total: number }>(
      'select count(*)::integer as total from public.lead_companies where siren = any($1::text[])',
      [Object.values(P)],
    )
    expect(rows[0].total).toBe(3)
  })
})
