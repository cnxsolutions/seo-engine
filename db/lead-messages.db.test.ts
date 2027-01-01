// ─────────────────────────────────────────────────────────────────────────────
// P5 — the validation queue and the sending (migration 038), against the LOCAL
// Supabase and its Mailpit: only the service key reaches the messages and the
// pauses; the night prepares a first e-mail inside the contact window and a
// reminder at J+6, nothing else (R7); a validated e-mail leaves once, exactly
// as validated, through the prospecting SMTP, with the header Brevo echoes; an
// answer stops the sequence; a complaint reported by Brevo opposes the prospect
// and pauses the sending until the operator resumes it.
//
// Fictitious companies 918000043… and `.example-p5.fr` names. Everything is
// deleted in afterAll — the opposition rows and the pauses too: they are this
// test's own.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest'
import type { Client } from 'pg'
import { connect } from '../scripts/db-connect.mjs'
import { saveAudits } from '@/lib/leads/audits'
import { defaultEventDeps, readBrevoEvents, recordBrevoEvents } from '@/lib/leads/brevo-events'
import { saveCompanies } from '@/lib/leads/companies'
import { saveCandidateDomains } from '@/lib/leads/domains'
import { newLeadToken } from '@/lib/leads/links'
import { currentPause, discardMessage, markOutcome, messageCounts, readMessageQueue, resumeSending, validateMessage } from '@/lib/leads/messages'
import { defaultSendDeps, prepareMessages, prepareQueue, sendProspectEmails, type SendDeps } from '@/lib/leads/send'
import { saveReadings } from '@/lib/leads/sites'
import { emailFingerprint } from '@/lib/leads/suppressions'
import { readEmailConfig } from '@/lib/email/config'
import { buildReport, type SiteObservation } from '@/src/core/domain/leads/audit'
import { BEHIND } from '@/src/core/domain/leads/audit.fixture'
import type { CreatedCompany } from '@/src/core/domain/leads/intake'

vi.mock('@/lib/settings/values', async (original) => ({
  ...(await original<typeof import('@/lib/settings/values')>()),
  prospectSignature: async () => ({ name: 'Camille', phone: '01 23 45 67 89', dial: '+33123456789' }),
}))

const TODAY = '2026-12-21'
const STARTED = new Date().toISOString()
const STAMP = Date.now().toString(36)
const D = (name: string) => `${name}.example-p5.fr`

/** One prospect per case: its window, whether it has an address and an audit, and a competitor who has more. */
const CASES = {
  ready: { siren: '918000043', from: '2026-12-10', until: '2027-01-05', email: true, audit: true },
  second: { siren: '918000050', from: '2026-12-10', until: '2027-01-05', email: true, audit: true },
  noAudit: { siren: '918000068', from: '2026-12-10', until: '2027-01-05', email: true, audit: false },
  notYet: { siren: '918000076', from: '2026-12-28', until: '2027-01-20', email: true, audit: true },
  past: { siren: '918000084', from: '2026-11-10', until: '2026-12-10', email: true, audit: true },
  noEmail: { siren: '918000092', from: '2026-12-10', until: '2027-01-05', email: false, audit: true },
  noGap: { siren: '918000100', from: '2026-12-10', until: '2027-01-05', email: true, audit: true },
} as const

const SIRENS = Object.values(CASES).map((entry) => entry.siren)
const emailOf = (siren: string) => `contact-${STAMP}@site-${siren}.example-p5.fr`

const OBSERVATION: SiteObservation = {
  state: 'open', announcement: null,
  siteUrl: 'https://site.example-p5.fr/',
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
    name: `ELECTRICITE FICTIVE ${siren}`,
    legalCategory: '5499',
    activity: '43.21A',
    activityNomenclature: 'NAFRev2',
    diffusion: 'O',
    administrativeState: 'A',
    createdOn: '2026-12-07',
    address: { street: null, postalCode: '10000', city: 'TROYES', cityCode: '10387' },
  }
}

/** Monday 21 December 2026, 17:55 in Paris: the last pass of the day sends what is left of the cap. */
const LAST_PASS = new Date('2026-12-21T17:55:00+01:00')

/** The real sending, through Mailpit, at the last pass of a Monday, with its settings given. */
function sending(overrides: Partial<SendDeps> = {}): SendDeps {
  return {
    ...defaultSendDeps,
    settings: async () => ({ enabled: true, sireneKey: null }),
    emailConfig: async () => readEmailConfig({ host: '127.0.0.1', port: 54325, secure: false, from: 'CNX Solutions <contact@cnx-solutions.fr>' }),
    webhookSecret: async () => 'secret-du-webhook-de-test-assez-long',
    now: () => LAST_PASS,
    ...overrides,
  }
}

/** `behind`: a competitor has more; otherwise its place was never read. */
const auditOf = (siren: string, behind: boolean) => ({
  leadId: leadIds.get(siren) as string,
  domain: D(`site-${siren}`),
  token: newLeadToken(),
  unsubscribeToken: newLeadToken(),
  report: buildReport({ ...OBSERVATION, siteUrl: `https://${D(`site-${siren}`)}/` }, TODAY, behind ? BEHIND : undefined),
})

async function messagesOf(siren: string) {
  const { rows } = await db.query<{ id: string; step: number; status: string; outcome: string | null; headers: Record<string, string> | null; subject: string | null }>(
    'select id, step, status, outcome, headers, subject from public.lead_messages where lead_id = $1 order by step',
    [leadIds.get(siren)],
  )
  return rows
}

async function preparedSirens(): Promise<string[]> {
  const { rows } = await db.query<{ siren: string }>(
    `select l.siren from public.lead_messages m join public.leads l on l.id = m.lead_id
      where l.siren = any($1::text[]) and m.step = 1 order by l.siren`,
    [SIRENS],
  )
  return rows.map((row) => row.siren)
}

async function mailpitMessage(to: string) {
  const mailpit = inject('mailpitUrl')
  let id: string | null = null
  for (let attempt = 0; attempt < 40 && !id; attempt++) {
    const search = await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)
    id = ((await search.json()) as { messages: Array<{ ID: string }> }).messages[0]?.ID ?? null
    if (!id) await new Promise((resolve) => setTimeout(resolve, 250))
  }
  if (!id) return null
  const headers = (await (await fetch(`${mailpit}/api/v1/message/${id}/headers`)).json()) as Record<string, string[]>
  const message = (await (await fetch(`${mailpit}/api/v1/message/${id}`)).json()) as { Subject: string; HTML: string }
  return { headers, message }
}

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  // A pause left open by an interrupted run of this file would stop every send below.
  await db.query('update public.lead_sending_pauses set ended_at = now() where ended_at is null')
  await saveCompanies(SIRENS.map(company))
  for (const entry of Object.values(CASES)) {
    const domain = D(`site-${entry.siren}`)
    await saveCandidateDomains([{ domain, siren: entry.siren, dns: 'web' }])
    await saveReadings([{ domain, siteClass: 'faible', siteUrl: `https://${domain}/`, sirensFound: [entry.siren], email: null, emailPage: null, nameSeen: true, addressSeen: null }])
    const email = entry.email ? emailOf(entry.siren) : null
    const { rows } = await db.query<{ id: string }>(
      `insert into public.leads (siren, domain, match, site_class, email, email_page, score, contact_from, contact_until)
       values ($1, $2, 'siren', 'faible', $3, $4, 70, $5, $6) returning id`,
      [entry.siren, domain, email, email ? `https://${domain}/contact` : null, entry.from, entry.until],
    )
    leadIds.set(entry.siren, rows[0].id)
  }
  await saveAudits(Object.values(CASES).filter((entry) => entry.audit).map(({ siren }) => auditOf(siren, siren !== CASES.noGap.siren)))
})

afterAll(async () => {
  if (!db) return
  const fingerprints = await Promise.all(SIRENS.map((siren) => emailFingerprint(emailOf(siren))))
  await db.query("delete from public.lead_suppressions where (kind = 'siren' and value = any($1::text[])) or (kind = 'email' and value = any($2::text[]))", [SIRENS, fingerprints])
  await db.query('delete from public.lead_sending_pauses where started_at >= $1', [STARTED])
  await db.query('delete from public.leads where siren = any($1::text[])', [SIRENS])
  await db.query(`delete from public.lead_domains where domain like '%.example-p5.fr'`)
  await db.query('delete from public.lead_companies where siren = any($1::text[])', [SIRENS])
  await db.end()
})

describe('droits', () => {
  it('les messages et les pauses ne se lisent ni ne s ecrivent qu avec la cle de service', async () => {
    const { rows } = await db.query<{ tbl: string; role: string; privilege: string }>(
      `select tbl, role, privilege
         from unnest(array['public.lead_messages', 'public.lead_sending_pauses']) as tbl,
              unnest(array['anon', 'authenticated']) as role,
              unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as privilege
        where has_table_privilege(role, tbl, privilege)`,
    )
    expect(rows).toEqual([])
    const rls = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class where oid in ('public.lead_messages'::regclass, 'public.lead_sending_pauses'::regclass) order by relname",
    )
    expect(rls.rows.every((row) => row.relrowsecurity)).toBe(true)
  })

  it('les fonctions ne s executent qu avec la cle de service', async () => {
    const functions = [
      'public.lead_prepare_messages(date)',
      'public.lead_messages_to_send(date, integer)',
      'public.lead_sending_figures(timestamptz)',
      'public.lead_message_queue(text, integer, integer)',
      'public.lead_message_counts()',
    ]
    const { rows } = await db.query<{ fn: string }>(
      `select fn from unnest($1::text[]) as fn, unnest(array['public', 'anon', 'authenticated']) as role
        where has_function_privilege(role, fn, 'EXECUTE')`,
      [functions],
    )
    expect(rows).toEqual([])
  })

  it('les parametres acceptent les groupes de la prospection (038, 052)', async () => {
    const { rows } = await db.query<{ def: string }>("select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'app_settings_group_id_check'")
    expect(rows[0].def).toContain("'prospection_email'")
    expect(rows[0].def).toContain("'pagespeed'")
  })
})

describe('la preparation de la nuit (R6, R7)', () => {
  it('un premier e-mail pour chaque prospect joignable, avec un ecart prouve (A5), dans sa fenetre ; rien d autre', async () => {
    const outcome = await prepareMessages({ settings: async () => ({ enabled: true, sireneKey: null }), prepare: prepareQueue, now: () => LAST_PASS })
    expect(outcome).toMatchObject({ status: 'done', remindersReady: 0 })
    expect(await preparedSirens()).toEqual([CASES.ready.siren, CASES.second.siren])
  })

  it('une seconde nuit ne prepare rien de plus, et un prospect n a qu un premier e-mail', async () => {
    await db.query('select * from public.lead_prepare_messages($1)', [TODAY])
    expect(await preparedSirens()).toEqual([CASES.ready.siren, CASES.second.siren])
    await expect(db.query('insert into public.lead_messages (lead_id, step) values ($1, 1)', [leadIds.get(CASES.ready.siren)])).rejects.toThrow(/lead_messages_once/)
  })

  it('la file les montre a valider, rendus, le meilleur score d abord', async () => {
    const queue = await readMessageQueue('ready', 1)
    const ours = queue.items.filter((item) => SIRENS.some((siren) => item.leadId === leadIds.get(siren)))
    expect(ours).toHaveLength(2)
    expect(ours[0]).toMatchObject({ step: 1, status: 'ready', town: 'TROYES', previewError: null, blockedNote: null, standingNote: expect.stringContaining('L’outil lira ce qu’il vend') })
    expect(ours[0].preview?.subject).toContain('on ne vous trouve pas')
    expect(ours[0].preview?.html).toContain('01 23 45 67 89')
    // On screen its button opens the operator's own link, and nobody unsubscribes the prospect by mistake.
    expect(ours[0].preview?.html).toContain(`href="${ours[0].auditUrl}" target="_blank"`)
    expect(ours[0].preview?.html).not.toContain('/desinscription/')
    expect(ours[0].gaps?.map((gap) => gap.title)).toEqual(['Il est sur la carte.', 'Il a 130 avis.', 'Son site a 55 pages, le vôtre 3.'])
    expect(queue.counts.ready).toBeGreaterThanOrEqual(2)
  })
})

describe('pas d ecart prouve, pas d e-mail (A5, 053)', () => {
  const night = () => db.query('select * from public.lead_prepare_messages($1)', [TODAY])
  const of = async () => (await messagesOf(CASES.noGap.siren)).map(({ status }) => status)

  it('l e-mail vient avec l ecart, expire sans lui, et revient avec lui', async () => {
    expect(await of()).toEqual([])
    await saveAudits([auditOf(CASES.noGap.siren, true)])
    await night()
    expect(await of()).toEqual(['ready'])

    const [message] = await messagesOf(CASES.noGap.siren)
    expect(await validateMessage(message.id, { companyLabel: null, subjectLabel: null })).toMatchObject({ kind: 'done' })
    await saveAudits([auditOf(CASES.noGap.siren, false)])
    await night()
    expect(await of()).toEqual(['expired'])

    await saveAudits([auditOf(CASES.noGap.siren, true)])
    await night()
    expect(await of()).toEqual(['ready'])
    const { rows } = await db.query('select html, validated_at from public.lead_messages where id = $1', [message.id])
    expect(rows).toEqual([{ html: null, validated_at: null }])
  })

  it('un e-mail expire pour un motif, ou ecarte, ne revient pas', async () => {
    const set = (status: string, error: string | null) => db.query('update public.lead_messages set status = $2, error = $3 where lead_id = $1', [leadIds.get(CASES.noGap.siren), status, error])
    await set('expired', 'entreprise devenue cliente')
    await night()
    expect(await of()).toEqual(['expired'])
    await set('discarded', null)
    await night()
    expect(await of()).toEqual(['discarded'])
  })
})

describe('un audit refait rend l e-mail a l operateur (045, 053)', () => {
  const statusOf = async () => (await messagesOf(CASES.ready.siren))[0].status

  it('valide sur un audit d avant P9c, il ne part pas : la migration et la nuit le rendent', async () => {
    const lead = leadIds.get(CASES.ready.siren)
    const [message] = await messagesOf(CASES.ready.siren)
    expect(await validateMessage(message.id, { companyLabel: null, subjectLabel: null })).toMatchObject({ kind: 'done' })
    const { rows } = await db.query<{ report: unknown }>('select report from public.lead_audits where lead_id = $1', [lead])
    const before = await messageCounts()

    await db.query(`update public.lead_audits set gaps = null, report = (report - 'place' - 'rival' - 'test') || '{"version": 1}' where lead_id = $1`, [lead])
    await db.query('select * from public.lead_prepare_messages($1)', [TODAY])
    expect(await statusOf()).toBe('ready')
    // La file dit pourquoi il attend, et ne le compte pas a valider (P9g).
    const blocked = (await readMessageQueue('ready', 1)).items.find((item) => item.id === message.id)
    expect(blocked).toMatchObject({ preview: null, standingNote: null, blockedNote: expect.any(String) })
    expect(await messageCounts()).toEqual({ ...before, validated: before.validated - 1, blocked: before.blocked + 1 })
    // Ni valide a la main, tant que l'audit n'est pas refait.
    expect(await validateMessage(message.id, { companyLabel: null, subjectLabel: null })).toMatchObject({ kind: 'problem' })

    await db.query('update public.lead_audits set gaps = 3, report = $2 where lead_id = $1', [lead, JSON.stringify(rows[0].report)])
    expect(await validateMessage(message.id, { companyLabel: null, subjectLabel: null })).toMatchObject({ kind: 'done' })
    await db.query("update public.lead_audits set audited_at = now() + interval '1 minute' where lead_id = $1", [lead])
    await db.query('select * from public.lead_prepare_messages($1)', [TODAY])
    expect(await statusOf()).toBe('ready')

    await db.query("update public.lead_audits set audited_at = now() - interval '1 minute' where lead_id = $1", [lead])
  })
})

describe('la validation et l envoi (MAIL-4, MAIL-5)', () => {
  it('rien ne part avant la validation', async () => {
    expect(await sendProspectEmails(sending())).toMatchObject({ status: 'done', sent: 0 })
  })

  it('valider fige le rendu, avec les corrections et l en-tete que Brevo renvoie', async () => {
    const [message] = await messagesOf(CASES.ready.siren)
    expect(await validateMessage(message.id, { companyLabel: 'Électricité Fictive', subjectLabel: null })).toEqual({ kind: 'done', status: 'validated' })
    const [validated] = await messagesOf(CASES.ready.siren)
    expect(validated.status).toBe('validated')
    expect(validated.headers?.['X-Mailin-custom']).toBe(`cnx-lead:${message.id}`)
    expect(validated.headers?.['List-Unsubscribe']).toMatch(/^<http:\/\/leads\.localhost:3000\/api\/leads\/desinscription\/[A-Za-z0-9_-]{43}>$/)
    // A second validation finds it moved.
    expect(await validateMessage(message.id, { companyLabel: null, subjectLabel: null })).toEqual({ kind: 'changed' })
  })

  it('l e-mail valide part une fois, tel quel, par le serveur de la prospection', async () => {
    expect(await sendProspectEmails(sending())).toMatchObject({ status: 'done', sent: 1 })
    const [sent] = await messagesOf(CASES.ready.siren)
    expect(sent.status).toBe('sent')
    expect(await sendProspectEmails(sending())).toMatchObject({ status: 'done', sent: 0 })

    const received = await mailpitMessage(emailOf(CASES.ready.siren))
    expect(received).not.toBeNull()
    expect(received?.headers['X-Mailin-Custom'] ?? received?.headers['X-Mailin-custom']).toEqual([`cnx-lead:${sent.id}`])
    expect(received?.headers['List-Unsubscribe-Post']).toEqual(['List-Unsubscribe=One-Click'])
    expect(received?.message.Subject).toBe(sent.subject)
    expect(received?.message.HTML).toContain('Électricité Fictive')
    expect(received?.message.HTML).not.toMatch(/<img/i)
  })

  it('un e-mail ecarte ne part jamais', async () => {
    const [message] = await messagesOf(CASES.second.siren)
    expect(await discardMessage(message.id)).toEqual({ kind: 'done', status: 'discarded' })
    expect(await validateMessage(message.id, { companyLabel: null, subjectLabel: null })).toEqual({ kind: 'changed' })
  })
})

describe('la relance et la reponse (MAIL-7, MAIL-8, R7)', () => {
  it('la relance se prepare a J+6 du premier envoi, pas avant', async () => {
    await db.query('select * from public.lead_prepare_messages($1)', [TODAY])
    expect((await messagesOf(CASES.ready.siren)).map((message) => message.step)).toEqual([1])

    await db.query("update public.lead_messages set sent_at = $2::date - 7 + time '10:00' where lead_id = $1 and step = 1", [leadIds.get(CASES.ready.siren), TODAY])
    await db.query('select * from public.lead_prepare_messages($1)', [TODAY])
    expect((await messagesOf(CASES.ready.siren)).map((message) => `${message.step}:${message.status}`)).toEqual(['1:sent', '2:ready'])
  })

  it('une reponse au premier e-mail arrete la sequence : la relance validee ne part pas', async () => {
    const [first, reminder] = await messagesOf(CASES.ready.siren)
    expect(await validateMessage(reminder.id, { companyLabel: null, subjectLabel: null })).toMatchObject({ kind: 'done' })
    expect(await markOutcome(first.id, 'replied')).toEqual({ kind: 'done', status: 'sent' })
    expect((await messagesOf(CASES.ready.siren)).map((message) => `${message.step}:${message.status}:${message.outcome}`)).toEqual([
      '1:sent:replied',
      '2:expired:null',
    ])
    expect(await sendProspectEmails(sending())).toMatchObject({ sent: 0 })
    expect(await markOutcome(first.id, 'replied')).toEqual({ kind: 'changed' })
  })
})

describe('les retours de Brevo (MAIL-6)', () => {
  it('une plainte oppose le prospect, et la premiere met l envoi en pause jusqu a la reprise', async () => {
    const [first] = await messagesOf(CASES.ready.siren)
    const events = readBrevoEvents([{ event: 'spam', email: emailOf(CASES.ready.siren), 'X-Mailin-custom': `cnx-lead:${first.id}` }])
    // The rates are read over the thirty days before the test's Monday, whatever the clock of the run.
    expect(await recordBrevoEvents(events, { ...defaultEventDeps, now: () => LAST_PASS })).toMatchObject({ recorded: 1, paused: 'complaints' })

    expect((await messagesOf(CASES.ready.siren))[0].outcome).toBe('complained')
    const lead = await db.query<{ email: string | null; opposed: boolean }>('select email, opposed_at is not null as opposed from public.leads where siren = $1', [CASES.ready.siren])
    expect(lead.rows[0]).toEqual({ email: null, opposed: true })
    const listed = await db.query<{ kind: string; reason: string }>(
      "select kind, reason from public.lead_suppressions where (kind = 'siren' and value = $1) or (kind = 'email' and value = $2) order by kind",
      [CASES.ready.siren, await emailFingerprint(emailOf(CASES.ready.siren))],
    )
    expect(listed.rows).toEqual([{ kind: 'email', reason: 'plainte' }, { kind: 'siren', reason: 'plainte' }])

    expect(await currentPause()).toMatchObject({ reason: 'complaints' })
    expect(await sendProspectEmails(sending())).toEqual({ status: 'off', reason: 'paused' })
    await resumeSending()
    expect(await currentPause()).toBeNull()
  })

  it('un envoi interrompu passe en echec, il ne repart jamais seul', async () => {
    const [message] = await messagesOf(CASES.second.siren)
    await db.query("update public.lead_messages set status = 'sending', domain = $2, subject = 's', html = 'h', body_text = 't', headers = '{}'::jsonb, validated_at = now() where id = $1", [
      message.id,
      D(`site-${CASES.second.siren}`),
    ])
    expect(await defaultSendDeps.failStale(new Date(Date.now() + 60_000))).toBeGreaterThanOrEqual(1)
    expect((await messagesOf(CASES.second.siren))[0].status).toBe('failed')
  })
})
