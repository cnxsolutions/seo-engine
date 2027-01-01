// ─────────────────────────────────────────────────────────────────────────────
// P4 — the mini-audit and the unsubscribe (migration 037), against the LOCAL
// Supabase and its Mailpit: only the service key reaches the audits, the night
// picks the prospects it can write to and no other, an audit made again keeps
// its tokens, a token opens its own audit and nothing else, unsubscribing puts
// the address and the company on the opposition list for good and erases the
// address at once, and the e-mail that arrives carries its one-click header
// and no image.
//
// Fictitious companies 918000001… and `.example-p4.fr` names. Everything is
// deleted in afterAll — the opposition rows too: they are this test's own.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import type { Client } from 'pg'
import { connect } from '../scripts/db-connect.mjs'
import { createSmtpMailer } from '@/lib/email/mailer'
import { publicAudit, unsubscribe, unsubscribeState } from '@/lib/leads/audit-pages'
import { readAuditPage, type AuditView } from '@/lib/leads/audit-list'
import { leadsToAudit, saveAudits, type NewAudit } from '@/lib/leads/audits'
import { saveCompanies } from '@/lib/leads/companies'
import { saveCandidateDomains } from '@/lib/leads/domains'
import { renderProspectEmail } from '@/lib/leads/email'
import { newLeadToken, prospectLinks } from '@/lib/leads/links'
import { saveReadings } from '@/lib/leads/sites'
import { saveStanding } from '@/lib/leads/standing-store'
import { emailFingerprint } from '@/lib/leads/suppressions'
import { buildReport, type SiteObservation } from '@/src/core/domain/leads/audit'
import { BEHIND, SHOP_BEHIND } from '@/src/core/domain/leads/audit.fixture'
import type { CreatedCompany } from '@/src/core/domain/leads/intake'

const TODAY = '2026-12-20'
const STAMP = Date.now().toString(36)
const D = (name: string) => `${name}.example-p4.fr`

/** One prospect per case: its address, its window, whether it unsubscribes. */
const CASES = {
  due: { siren: '918000001', email: true, until: '2027-01-10' },
  noEmail: { siren: '918000019', email: false, until: '2027-01-10' },
  pastWindow: { siren: '918000027', email: true, until: '2026-12-01' },
  leaving: { siren: '918000035', email: true, until: '2027-01-10' },
} as const

const SIRENS = Object.values(CASES).map((entry) => entry.siren)
const emailOf = (siren: string) => `contact-${STAMP}@site-${siren}.example-p4.fr`

const OBSERVATION: SiteObservation = {
  state: 'open', announcement: null,
  siteUrl: 'https://site.example-p4.fr/',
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

function company(siren: string): CreatedCompany {
  return {
    siren,
    siret: `${siren}00017`,
    name: `PLOMBERIE FICTIVE ${siren}`,
    legalCategory: '5499',
    activity: '43.22A',
    activityNomenclature: 'NAFRev2',
    diffusion: 'O',
    administrativeState: 'A',
    createdOn: '2026-12-01',
    address: { street: null, postalCode: '10000', city: 'TROYES', cityCode: '10387' },
  }
}

function audit(siren: string, domain = D(`site-${siren}`)): NewAudit {
  return {
    leadId: leadIds.get(siren) as string,
    domain,
    token: newLeadToken(),
    unsubscribeToken: newLeadToken(),
    report: buildReport({ ...OBSERVATION, siteUrl: `https://${domain}/` }, TODAY),
  }
}

async function dueSirens(): Promise<string[]> {
  const due = await leadsToAudit(TODAY, 1_000)
  return SIRENS.filter((siren) => due.some((entry) => entry.leadId === leadIds.get(siren)))
}

async function tokensOf(siren: string) {
  const { rows } = await db.query<{ token: string; unsubscribe_token: string; domain: string; viewed: boolean }>(
    'select token, unsubscribe_token, domain, viewed_at is not null as viewed from public.lead_audits where lead_id = $1',
    [leadIds.get(siren)],
  )
  return rows[0]
}

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  await saveCompanies(SIRENS.map(company))
  for (const entry of Object.values(CASES)) {
    const domain = D(`site-${entry.siren}`)
    await saveCandidateDomains([{ domain, siren: entry.siren, dns: 'web' }])
    await saveReadings([{ domain, siteClass: 'faible', siteUrl: `https://${domain}/`, sirensFound: [entry.siren], email: null, emailPage: null, nameSeen: true, addressSeen: null }])
    const email = entry.email ? emailOf(entry.siren) : null
    const { rows } = await db.query<{ id: string }>(
      `insert into public.leads (siren, domain, match, site_class, email, email_page, score, contact_from, contact_until)
       values ($1, $2, 'siren', 'faible', $3, $4, 70, '2026-11-25', $5) returning id`,
      [entry.siren, domain, email, email ? `https://${domain}/contact` : null, entry.until],
    )
    leadIds.set(entry.siren, rows[0].id)
  }
  // A second domain of the first company, for the audit made again.
  await saveCandidateDomains([{ domain: D('nouveau'), siren: CASES.due.siren, dns: 'web' }])
  await saveReadings([{ domain: D('nouveau'), siteClass: 'correct', siteUrl: `https://${D('nouveau')}/`, sirensFound: [CASES.due.siren], email: null, emailPage: null, nameSeen: true, addressSeen: null }])
})

afterAll(async () => {
  if (!db) return
  const fingerprints = await Promise.all(SIRENS.map((siren) => emailFingerprint(emailOf(siren))))
  await db.query("delete from public.lead_suppressions where (kind = 'siren' and value = any($1::text[])) or (kind = 'email' and value = any($2::text[]))", [SIRENS, fingerprints])
  await db.query('delete from public.leads where siren = any($1::text[])', [SIRENS])
  await db.query(`delete from public.lead_domains where domain like '%.example-p4.fr'`)
  await db.query('delete from public.lead_companies where siren = any($1::text[])', [SIRENS])
  await db.end()
})

describe('droits', () => {
  it('les audits ne se lisent ni ne s ecrivent qu avec la cle de service', async () => {
    const { rows } = await db.query<{ role: string; privilege: string }>(
      `select role, privilege
         from unnest(array['anon', 'authenticated']) as role,
              unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as privilege
        where has_table_privilege(role, 'public.lead_audits', privilege)`,
    )
    expect(rows).toEqual([])
    const rls = await db.query<{ relrowsecurity: boolean }>("select relrowsecurity from pg_class where oid = 'public.lead_audits'::regclass")
    expect(rls.rows[0].relrowsecurity).toBe(true)
  })

  it('les deux fonctions ne s executent qu avec la cle de service', async () => {
    const functions = ['public.lead_audits_due(date, integer)', 'public.lead_save_audits(jsonb)']
    const { rows } = await db.query<{ fn: string }>(
      `select fn from unnest($1::text[]) as fn, unnest(array['public', 'anon', 'authenticated']) as role
        where has_function_privilege(role, fn, 'EXECUTE')`,
      [functions],
    )
    expect(rows).toEqual([])
  })
})

describe('les prospects a auditer', () => {
  it('ceux qu on peut joindre, dont la fenetre n est pas passee', async () => {
    expect(await dueSirens()).toEqual([CASES.due.siren, CASES.leaving.siren])
  })

  it('un cabinet deja installe aussi, depuis le nouvel e-mail (053)', async () => {
    const setSource = (source: string) => db.query('update public.lead_companies set source = $2 where siren = $1', [CASES.due.siren, source])
    await setSource('sirene_stock')
    expect(await dueSirens()).toEqual([CASES.due.siren, CASES.leaving.siren])
    await setSource('sirene')
  })

  it('un audit enregistre les sort de la liste ; refait pour un autre domaine, il garde ses jetons', async () => {
    await saveAudits([audit(CASES.due.siren), audit(CASES.leaving.siren)])
    expect(await dueSirens()).toEqual([])
    const before = await tokensOf(CASES.due.siren)

    await db.query('update public.leads set domain = $2 where siren = $1', [CASES.due.siren, D('nouveau')])
    expect(await dueSirens()).toEqual([CASES.due.siren])
    await saveAudits([audit(CASES.due.siren, D('nouveau'))])
    expect(await tokensOf(CASES.due.siren)).toEqual({ ...before, domain: D('nouveau') })
    expect(await dueSirens()).toEqual([])
  })

  it('un audit garde le nombre d ecarts que l e-mail peut citer (053)', async () => {
    const gaps = async () => (await db.query<{ gaps: number | null }>('select gaps from public.lead_audits where lead_id = $1', [leadIds.get(CASES.due.siren)])).rows[0].gaps
    expect(await gaps()).toBe(0)
    await saveAudits([{ ...audit(CASES.due.siren, D('nouveau')), report: buildReport(OBSERVATION, TODAY, BEHIND) }])
    expect(await gaps()).toBe(3)
    await saveAudits([audit(CASES.due.siren, D('nouveau'))])
  })

  it('un audit d avant P9b est a refaire, garde ses jetons et s ouvre toujours (045, 053)', async () => {
    const before = await tokensOf(CASES.due.siren)
    await db.query(`update public.lead_audits set gaps = null, report = (report - 'seen' - 'place' - 'rival' - 'test') || '{"version": 1}' where lead_id = $1`, [leadIds.get(CASES.due.siren)])
    expect(await dueSirens()).toEqual([CASES.due.siren])
    // En attendant, le lien d'un e-mail deja parti ouvre toujours l'ancien.
    expect((await publicAudit(before.token))?.report.seen).toBeNull()
    await db.query('update public.lead_audits set viewed_at = null where lead_id = $1', [leadIds.get(CASES.due.siren)])

    await saveAudits([audit(CASES.due.siren, D('nouveau'))])
    expect(await tokensOf(CASES.due.siren)).toEqual(before)
    expect(await dueSirens()).toEqual([])
  })

  it('un audit dont la place a ete lue depuis est a refaire, une fois (052)', async () => {
    const leadId = leadIds.get(CASES.due.siren) as string
    const standing = { outcome: 'absent' as const, trade: 'plombier', town: 'Troyes', query: 'plombier Troyes', rank: null, resultsRead: 40, own: null, competitor: null, leaders: [], readOn: TODAY }
    const place = (outcome: 'absent' | 'online') =>
      saveStanding({ leadId, domain: D('nouveau'), siteUrl: '', name: '', attempts: 0 }, outcome === 'online' ? { outcome } : standing, TODAY)
    await place('online')
    expect(await dueSirens()).toEqual([])
    await place('absent')
    expect(await dueSirens()).toEqual([CASES.due.siren])

    const { competitor, ...read } = standing
    const report = buildReport(OBSERVATION, TODAY, { place: { ...read, competitor }, shop: null, demand: null, rivalPages: null, rivalTest: null, test: null })
    await saveAudits([{ ...audit(CASES.due.siren, D('nouveau')), report }])
    expect(await dueSirens()).toEqual([])
    const { token } = await tokensOf(CASES.due.siren)
    expect((await publicAudit(token, { dated: false }))?.report).toEqual(report)
    expect((await tokensOf(CASES.due.siren)).viewed).toBe(false)
  })

  it('un audit dont le volume est arrive depuis est a refaire, une fois, sauf si son e-mail est valide (054)', async () => {
    const leadId = leadIds.get(CASES.due.siren) as string
    // Fait le 20/12 sur une place, sans volume.
    const query = 'plombier Troyes-l’Essai'
    const place = { outcome: 'absent' as const, query, rank: null, resultsRead: 40, own: null, competitor: null, leaders: [], readOn: TODAY }
    await saveStanding({ leadId, domain: D('nouveau'), siteUrl: '', name: '', attempts: 0 }, { ...place, trade: 'plombier', town: 'Troyes-l’Essai' }, TODAY)
    const saved = (demand: { low: number; high: number; readOn: string } | null) =>
      saveAudits([{ ...audit(CASES.due.siren, D('nouveau')), report: buildReport(OBSERVATION, TODAY, { place, shop: null, demand, rivalPages: null, rivalTest: null, test: null }) }])
    const answered = (low: number | null, high: number | null) =>
      db.query(
        `insert into public.keyword_metrics (keyword_normalized, keyword, volume_low, volume_high) values ('plombier troyes l essai', $1, $2, $3)
         on conflict (keyword_normalized, zone, language) do update set volume_low = excluded.volume_low, volume_high = excluded.volume_high`,
        [query, low, high],
      )
    try {
      await saved(null)
      expect(await dueSirens()).toEqual([])
      await answered(null, null)
      expect(await dueSirens()).toEqual([])
      await answered(100, 1_000)
      expect(await dueSirens()).toEqual([CASES.due.siren])
      // Un rapport d'avant P9d n'a pas la cle du tout.
      await db.query("update public.lead_audits set report = report - 'demand' where lead_id = $1", [leadId])
      expect(await dueSirens()).toEqual([CASES.due.siren])

      await db.query(
        `insert into public.lead_messages (lead_id, step, status, domain, subject, html, body_text, headers, validated_at)
         values ($1, 1, 'validated', $2, 'Objet', '<p>x</p>', 'x', '{}', now())`,
        [leadId, D('nouveau')],
      )
      expect(await dueSirens()).toEqual([])
      await db.query('delete from public.lead_messages where lead_id = $1', [leadId])

      await saved({ low: 100, high: 1_000, readOn: TODAY })
      expect(await dueSirens()).toEqual([])
    } finally {
      await db.query('delete from public.lead_messages where lead_id = $1', [leadId])
      await db.query("delete from public.keyword_metrics where keyword_normalized = 'plombier troyes l essai'")
    }
  })

  it('une boutique cherchee depuis est a refaire, une fois, puis quand son volume arrive, sauf si son e-mail est valide (057)', async () => {
    const leadId = leadIds.get(CASES.due.siren) as string
    const query = 'laque satinée d’essai'
    const shop = { ...SHOP_BEHIND.shop!, query }
    const search = (outcome: 'listed' | 'unlisted' | 'no_demand' | 'waiting') =>
      saveStanding({ leadId, domain: D('nouveau'), siteUrl: '', name: '', attempts: 0 }, outcome === 'listed' || outcome === 'unlisted'
        ? { outcome, audience: 'shop', products: [query], query, rank: outcome === 'listed' ? 5 : null, resultsRead: 9, google: { known: true, ai: 'none', holders: [], rival: null } }
        : { outcome, audience: 'shop', products: [query] }, TODAY)
    const saved = (report: NewAudit['report']) => saveAudits([{ ...audit(CASES.due.siren, D('nouveau')), report }])
    const plain = buildReport(OBSERVATION, TODAY)
    const validated = () => db.query(
      `insert into public.lead_messages (lead_id, step, status, domain, subject, html, body_text, headers, validated_at)
       values ($1, 1, 'validated', $2, 'Objet', '<p>x</p>', 'x', '{}', now())`,
      [leadId, D('nouveau')],
    )
    try {
      await saved(plain)
      // Pas encore cherchee, ou rien a comparer : l'audit de la nuit suffit.
      for (const outcome of ['waiting', 'no_demand'] as const) {
        await search(outcome)
        expect(await dueSirens(), outcome).toEqual([])
      }
      for (const outcome of ['listed', 'unlisted'] as const) {
        await search(outcome)
        expect(await dueSirens(), outcome).toEqual([CASES.due.siren])
      }
      // Un rapport d'avant F2 n'a pas la cle du tout.
      await db.query("update public.lead_audits set report = report - 'shop' where lead_id = $1", [leadId])
      expect(await dueSirens()).toEqual([CASES.due.siren])
      // Un e-mail valide mene a la page qu'il decrit : elle ne change plus.
      await validated()
      expect(await dueSirens()).toEqual([])
      await db.query('delete from public.lead_messages where lead_id = $1', [leadId])
      // Passee en page d'attente depuis, elle garde l'audit de son ouverture.
      await saved(buildReport({ ...OBSERVATION, state: 'announced', announcement: 'bientôt en ligne' }, TODAY))
      expect(await dueSirens()).toEqual([])

      const report = buildReport(OBSERVATION, TODAY, { ...SHOP_BEHIND, shop, demand: null })
      await saved(report)
      expect(await dueSirens()).toEqual([])
      expect((await publicAudit((await tokensOf(CASES.due.siren)).token, { dated: false }))?.report).toEqual(report)

      await db.query("insert into public.keyword_metrics (keyword_normalized, keyword, volume_low, volume_high) values ('laque satinee d essai', $1, 1000, 10000)", [query])
      expect(await dueSirens()).toEqual([CASES.due.siren])
      await validated()
      expect(await dueSirens()).toEqual([])
      await db.query('delete from public.lead_messages where lead_id = $1', [leadId])
      await saved(buildReport(OBSERVATION, TODAY, { ...SHOP_BEHIND, shop }))
      expect(await dueSirens()).toEqual([])
    } finally {
      await db.query('delete from public.lead_messages where lead_id = $1', [leadId])
      await db.query("delete from public.keyword_metrics where keyword_normalized = 'laque satinee d essai'")
      await db.query('delete from public.lead_standings where lead_id = $1', [leadId])
      await saved(plain)
    }
  })

  it('un audit sans test de vitesse se retente trois jours apres, sauf si son e-mail est valide (052)', async () => {
    const leadId = leadIds.get(CASES.due.siren)
    const auditedOn = (day: string) => db.query('update public.lead_audits set audited_at = $2::timestamptz where lead_id = $1', [leadId, `${day}T01:30:00+01:00`])
    await auditedOn('2026-12-18')
    expect(await dueSirens()).toEqual([])
    await auditedOn('2026-12-17')
    expect(await dueSirens()).toEqual([CASES.due.siren])
    await db.query(
      `insert into public.lead_messages (lead_id, step, status, domain, subject, html, body_text, headers, validated_at)
       values ($1, 1, 'validated', $2, 'Objet', '<p>x</p>', 'x', '{}', now())`,
      [leadId, D('nouveau')],
    )
    expect(await dueSirens()).toEqual([])
    await db.query('delete from public.lead_messages where lead_id = $1', [leadId])
    await auditedOn(TODAY)
  })

  it('refuse un rapport d une version inconnue (052)', async () => {
    const wrong = { ...audit(CASES.due.siren), report: { ...buildReport(OBSERVATION, TODAY), version: 3 as unknown as 2 } }
    await expect(saveAudits([wrong])).rejects.toThrow(/lead_audits_report_check/)
  })

  it('refuse un jeton qui n a pas la forme attendue', async () => {
    await expect(saveAudits([{ ...audit(CASES.noEmail.siren), token: 'court' }])).rejects.toThrow(/audits non enregistrés/)
  })
})

describe('la liste des audits (P9h)', () => {
  const NOW = new Date(`${TODAY}T12:00:00Z`)
  const shown = async (view: AuditView) => {
    const { items, counts } = await readAuditPage(view, 1, NOW)
    return { item: items.find(({ leadId }) => leadId === leadIds.get(CASES.due.siren)), count: counts[view] }
  }

  it('range un audit dans sa vue, avec son entreprise et l etat de son e-mail', async () => {
    const leadId = leadIds.get(CASES.due.siren)
    await saveAudits([{ ...audit(CASES.due.siren, D('nouveau')), report: buildReport(OBSERVATION, TODAY, BEHIND) }])
    const behind = await shown('behind')
    expect(behind.item).toMatchObject({ companyName: `PLOMBERIE FICTIVE ${CASES.due.siren}`, town: 'TROYES', state: 'behind', message: null, speed: 70 })
    expect(behind.item?.gaps).toHaveLength(3)
    expect((await shown('new')).item?.state).toBe('behind')

    await db.query(
      `insert into public.lead_messages (lead_id, step, status, domain, subject, html, body_text, headers, validated_at)
       values ($1, 1, 'validated', $2, 'Objet', '<p>x</p>', 'x', '{}', now())`,
      [leadId, D('nouveau')],
    )
    expect((await shown('behind')).item?.message).toBe('validated')
    await db.query('delete from public.lead_messages where lead_id = $1', [leadId])

    await saveAudits([audit(CASES.due.siren, D('nouveau'))])
    const after = await shown('behind')
    expect(after.item).toBeUndefined()
    expect(after.count).toBe(behind.count - 1)
    expect((await shown('old')).item).toBeUndefined()
  })

  it('un site en preparation a sa vue, et n est pas « un concurrent devant » (P10)', async () => {
    const before = { launch: await shown('launch'), behind: await shown('behind') }
    const waiting = { ...OBSERVATION, state: 'announced' as const, announcement: 'bientôt en ligne' }
    await saveAudits([{ ...audit(CASES.due.siren, D('nouveau')), report: buildReport(waiting, TODAY, BEHIND, '43.22A') }])
    const launch = await shown('launch')
    expect(launch.item).toMatchObject({ state: 'launch', message: null })
    expect(launch.count).toBe(before.launch.count + 1)
    expect((await shown('behind')).count).toBe(before.behind.count)
    expect((await shown('behind')).item).toBeUndefined()
    expect((await shown('new')).item?.state).toBe('launch')
    await saveAudits([audit(CASES.due.siren, D('nouveau'))])
    expect((await shown('launch')).item).toBeUndefined()
  })

  it('une boutique en ligne a sa vue, avec sa place sur Google (P9f)', async () => {
    const lead = { leadId: leadIds.get(CASES.due.siren) as string, domain: D('nouveau'), siteUrl: '', name: '', attempts: 0 }
    const before = await shown('shops')
    expect(before.item).toBeUndefined()
    const google = { known: true, ai: 'none' as const, holders: [], rival: null }
    await saveStanding(lead, { outcome: 'unlisted', audience: 'shop', products: ['laque satinée'], query: 'laque satinée', resultsRead: 9, google }, TODAY)
    const after = await shown('shops')
    expect(after.count).toBe(before.count + 1)
    expect(after.item).toMatchObject({ state: 'shop_unlisted', message: null, standing: { query: 'laque satinée', google } })
    // Un metier d une ville n y est pas.
    await saveStanding(lead, { outcome: 'waiting', audience: 'local', trade: 'plombier', town: 'Brest' }, TODAY)
    expect(await shown('shops')).toEqual(before)
    await db.query('delete from public.lead_standings where lead_id = $1', [lead.leadId])
  })

  it('une page au-dela de la derniere est vide, pas une erreur', async () => {
    expect((await readAuditPage('new', 9_999, NOW)).items).toEqual([])
  })
})

describe('la page d audit', () => {
  it('un jeton ouvre son audit, date sa premiere ouverture, et rien d autre', async () => {
    const { token } = await tokensOf(CASES.due.siren)
    const opened = await publicAudit(token)
    expect(opened).toMatchObject({ domain: D('nouveau') })
    expect(opened?.report.readOn).toBe(TODAY)
    expect((await tokensOf(CASES.due.siren)).viewed).toBe(true)

    expect(await publicAudit(newLeadToken())).toBeNull()
    expect(await publicAudit('../etc')).toBeNull()
    // Le jeton de desinscription n'ouvre pas l'audit.
    expect(await publicAudit((await tokensOf(CASES.due.siren)).unsubscribe_token)).toBeNull()
  })
})

describe('la desinscription (MAIL-3)', () => {
  it('ne change rien a l ouverture de la page', async () => {
    const { unsubscribe_token: token } = await tokensOf(CASES.leaving.siren)
    expect(await unsubscribeState(token)).toEqual({ maskedEmail: expect.stringMatching(/^co…@site-918000035\.example-p4\.fr$/), done: false })
    expect(await unsubscribeState(newLeadToken())).toBeNull()
  })

  it('met l adresse et l entreprise sur la liste pour toujours, efface l adresse, ferme l audit', async () => {
    const before = await readAuditPage('new', 1, new Date(`${TODAY}T12:00:00Z`))
    expect(before.items.map(({ leadId }) => leadId)).toContain(leadIds.get(CASES.leaving.siren))
    const { token: auditToken, unsubscribe_token: token } = await tokensOf(CASES.leaving.siren)
    expect(await unsubscribe(token)).toEqual({ maskedEmail: null, done: true })

    const listed = await db.query<{ kind: string; reason: string }>(
      "select kind, reason from public.lead_suppressions where (kind = 'siren' and value = $1) or (kind = 'email' and value = $2) order by kind",
      [CASES.leaving.siren, await emailFingerprint(emailOf(CASES.leaving.siren))],
    )
    expect(listed.rows).toEqual([{ kind: 'email', reason: 'opposition' }, { kind: 'siren', reason: 'opposition' }])

    const lead = await db.query<{ email: string | null; email_page: string | null; opposed: boolean }>(
      'select email, email_page, opposed_at is not null as opposed from public.leads where siren = $1',
      [CASES.leaving.siren],
    )
    expect(lead.rows[0]).toEqual({ email: null, email_page: null, opposed: true })
    expect(await publicAudit(auditToken)).toBeNull()
    // Son audit quitte aussi la liste de l'operateur (P9h).
    const after = await readAuditPage('new', 1, new Date(`${TODAY}T12:00:00Z`))
    expect(after.items.map(({ leadId }) => leadId)).not.toContain(leadIds.get(CASES.leaving.siren))
    expect(await unsubscribeState(token)).toEqual({ maskedEmail: null, done: true })
    // Une seconde fois, rien ne change.
    expect(await unsubscribe(token)).toEqual({ maskedEmail: null, done: true })
  })

  it('un prospect desinscrit ne peut pas retrouver d adresse', async () => {
    await expect(db.query('update public.leads set email = $2, email_page = $3 where siren = $1', [CASES.leaving.siren, 'x@y.fr', 'https://y.fr/'])).rejects.toThrow(
      /leads_opposed_without_email/,
    )
  })
})

describe('l e-mail recu (recette de P4)', () => {
  it('arrive avec la desinscription en un clic, ses mentions, et sans aucune image', async () => {
    const tokens = await tokensOf(CASES.due.siren)
    const links = prospectLinks('http://leads.localhost:3000', { token: tokens.token, unsubscribeToken: tokens.unsubscribe_token })
    const to = emailOf(CASES.due.siren)
    const email = renderProspectEmail({
      to,
      companyName: `PLOMBERIE FICTIVE ${CASES.due.siren}`,
      domain: D('nouveau'),
      report: buildReport(OBSERVATION, TODAY, BEHIND),
      links,
      signature: { name: 'Camille', phone: '01 23 45 67 89', dial: '+33123456789' },
    })
    await createSmtpMailer({ host: '127.0.0.1', port: 54325, secure: false, auth: null }, 'CNX Solutions <contact@cnx-solutions.fr>').send(email)

    const mailpit = inject('mailpitUrl')
    let id: string | null = null
    for (let attempt = 0; attempt < 40 && !id; attempt++) {
      const search = await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)
      id = ((await search.json()) as { messages: Array<{ ID: string }> }).messages[0]?.ID ?? null
      if (!id) await new Promise((resolve) => setTimeout(resolve, 250))
    }
    expect(id).not.toBeNull()

    const message = (await (await fetch(`${mailpit}/api/v1/message/${id}`)).json()) as { HTML: string; Text: string }
    const headers = (await (await fetch(`${mailpit}/api/v1/message/${id}/headers`)).json()) as Record<string, string[]>
    expect(headers['List-Unsubscribe']).toEqual([`<${links.unsubscribeOneClick}>`])
    expect(headers['List-Unsubscribe-Post']).toEqual(['List-Unsubscribe=One-Click'])
    expect(message.HTML).not.toMatch(/<img/i)
    for (const mention of ['pour lui proposer ses services', 'Vos données et vos droits', 'Ne plus recevoir nos messages']) {
      expect(message.HTML).toContain(mention)
      expect(message.Text).toContain(mention)
    }
  })
})
