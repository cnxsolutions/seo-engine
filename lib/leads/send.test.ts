import { describe, expect, it, vi } from 'vitest'
import type { OutgoingEmail } from '@/lib/email/templates'
import { MAX_ATTEMPTS, prepareMessages, readSendingState, sendProspectEmails, type SendableMessage, type SendDeps } from './send'

// 2026-12-21 is a Monday; 10:00 in Paris.
const NOW = new Date('2026-12-21T10:00:00+01:00')

function message(id: string, overrides: Partial<SendableMessage> = {}): SendableMessage {
  return {
    id,
    leadId: `lead-${id}`,
    step: 1,
    siren: '918000001',
    email: `contact@${id}.example-p5.fr`,
    domain: `${id}.example-p5.fr`,
    subject: `Sujet ${id}`,
    html: '<p>html</p>',
    text: 'texte',
    headers: { 'X-Mailin-custom': `cnx-lead:${id}` },
    ...overrides,
  }
}

interface Harness {
  deps: SendDeps
  sent: OutgoingEmail[]
  released: { id: string; status: string; error: string }[]
  markedSent: string[]
}

function harness(overrides: Partial<SendDeps> = {}, queue: SendableMessage[] = [message('a'), message('b')]): Harness {
  const sent: OutgoingEmail[] = []
  const released: Harness['released'] = []
  const markedSent: string[] = []
  const attempts = new Map<string, number>()
  const deps: SendDeps = {
    settings: async () => ({ enabled: true, sireneKey: 'k' }),
    emailConfig: async () => ({
      ok: true,
      config: {
        smtp: { host: 'smtp-relay.brevo.com', port: 587, secure: false, auth: { user: 'u', pass: 'p' } },
        from: 'CNX Solutions <contact@cnx-solutions.fr>',
        operatorEmail: null,
        publicUrl: 'https://seo.cnx-solutions.fr',
      },
    }),
    webhookSecret: async () => 'x'.repeat(32),
    pause: async () => null,
    figures: async () => ({ sent: 0, bounced: 0, complained: 0, replied: 0, firstSentAt: null }),
    toSend: async (_today, limit) => queue.slice(0, limit),
    clientHosts: async () => new Set<string>(),
    isSuppressed: async () => false,
    claim: async (id) => {
      const next = (attempts.get(id) ?? 0) + 1
      attempts.set(id, next)
      return next
    },
    markSent: async (id) => {
      markedSent.push(id)
    },
    automatic: async () => 0,
    release: async (id, status, error) => {
      released.push({ id, status, error })
    },
    failStale: async () => 0,
    mailer: () => ({
      send: async (email) => {
        sent.push(email)
      },
    }),
    now: () => NOW,
    ...overrides,
  }
  return { deps, sent, released, markedSent }
}

describe('sendProspectEmails — what must be there before anything leaves', () => {
  it('sends nothing with the prospecting switch off', async () => {
    const h = harness({ settings: async () => ({ enabled: false, sireneKey: 'k' }) })
    expect(await sendProspectEmails(h.deps)).toEqual({ status: 'off', reason: 'disabled' })
    expect(h.sent).toHaveLength(0)
  })

  it('sends nothing without the prospecting SMTP, never through another one', async () => {
    const h = harness({ emailConfig: async () => ({ ok: false, reason: 'aucun serveur' }) })
    expect(await sendProspectEmails(h.deps)).toMatchObject({ status: 'off', reason: 'no_smtp' })
    expect(h.sent).toHaveLength(0)
  })

  it('sends nothing without the webhook secret: nothing could pause it (MAIL-6)', async () => {
    const h = harness({ webhookSecret: async () => null })
    expect(await sendProspectEmails(h.deps)).toMatchObject({ status: 'off', reason: 'no_webhook' })
    expect(h.sent).toHaveLength(0)
  })

  it('sends nothing while a pause is open, automatic or manual', async () => {
    const h = harness({ pause: async () => ({ reason: 'complaints', startedAt: '2026-12-20T10:00:00Z', figures: null }) })
    expect(await sendProspectEmails(h.deps)).toMatchObject({ status: 'off', reason: 'paused' })
    expect(h.sent).toHaveLength(0)
  })

  it('lets no automatic segment validate anything while a pause is open (SUIV-3)', async () => {
    const automatic = vi.fn(async () => 3)
    const h = harness({ automatic, pause: async () => ({ reason: 'manual', startedAt: '2026-12-20T10:00:00Z', figures: null }) })
    await sendProspectEmails(h.deps)
    expect(automatic).not.toHaveBeenCalled()
  })

  it('lets the automatic segments validate first, then sends under the same cap', async () => {
    const h = harness({ automatic: async () => 3 })
    expect(await sendProspectEmails(h.deps)).toMatchObject({ status: 'done', sent: 1, autoValidated: 3 })
  })
})

describe('sendProspectEmails — the cap (R10)', () => {
  it('sends a few per pass, the day spread over its passes', async () => {
    const queue = Array.from({ length: 10 }, (_, i) => message(`m${i}`))
    const h = harness({}, queue)
    // 10:00: 48 passes left for 20 e-mails, one now.
    expect(await sendProspectEmails(h.deps)).toMatchObject({ status: 'done', sent: 1, cap: 20, sentToday: 1 })
    expect(h.sent.map((email) => email.subject)).toEqual(['Sujet m0'])
  })

  it('sends nothing once the day’s cap is reached, nor outside sending hours', async () => {
    const full = harness({ figures: async () => ({ sent: 20, bounced: 0, complained: 0, replied: 0, firstSentAt: '2026-12-21T08:00:00Z' }) })
    expect(await sendProspectEmails(full.deps)).toMatchObject({ status: 'done', sent: 0 })
    const night = harness({ now: () => new Date('2026-12-21T20:00:00+01:00') })
    expect(await sendProspectEmails(night.deps)).toMatchObject({ status: 'done', sent: 0 })
    expect([...full.sent, ...night.sent]).toHaveLength(0)
  })

  it('counts the day from midnight in Paris, and the step of the cap from the first send', async () => {
    const figures = vi.fn(async () => ({ sent: 0, bounced: 0, complained: 0, replied: 0, firstSentAt: '2026-11-01T09:00:00Z' }))
    const h = harness({ figures, now: () => new Date('2026-12-21T17:55:00+01:00') }, Array.from({ length: 60 }, (_, i) => message(`m${i}`)))
    expect(await sendProspectEmails(h.deps)).toMatchObject({ cap: 50, sent: 50 })
    expect(figures).toHaveBeenCalledWith('2026-12-21T00:00:00+01:00')
  })

  it('sends what is sent to the SMTP exactly as validated', async () => {
    const h = harness({ now: () => new Date('2026-12-21T17:55:00+01:00') }, [message('a')])
    await sendProspectEmails(h.deps)
    expect(h.sent[0]).toEqual({
      to: 'contact@a.example-p5.fr',
      subject: 'Sujet a',
      html: '<p>html</p>',
      text: 'texte',
      headers: { 'X-Mailin-custom': 'cnx-lead:a' },
    })
    expect(h.markedSent).toEqual(['a'])
  })
})

describe('sendProspectEmails — R1 right before sending', () => {
  const late = () => new Date('2026-12-21T17:55:00+01:00')

  it('drops a company that became a client, whatever the www', async () => {
    const h = harness({ now: late, clientHosts: async () => new Set(['a.example-p5.fr']) }, [message('a', { domain: 'www.a.example-p5.fr' }), message('b')])
    expect(await sendProspectEmails(h.deps)).toMatchObject({ sent: 1, excluded: 1 })
    expect(h.released).toEqual([{ id: 'a', status: 'expired', error: 'entreprise devenue cliente' }])
    expect(h.sent.map((email) => email.to)).toEqual(['contact@b.example-p5.fr'])
  })

  it('drops an address or a company on the opposition list', async () => {
    const isSuppressed = vi.fn(async ({ email }: { email?: string | null }) => email === 'contact@a.example-p5.fr')
    const h = harness({ now: late, isSuppressed })
    expect(await sendProspectEmails(h.deps)).toMatchObject({ sent: 1, excluded: 1 })
    expect(isSuppressed).toHaveBeenCalledWith({ email: 'contact@a.example-p5.fr', siren: '918000001' })
    expect(h.released[0]).toMatchObject({ id: 'a', status: 'expired' })
  })

  it('skips a message another hand took meanwhile', async () => {
    const h = harness({ now: late, claim: async (id) => (id === 'a' ? null : 1) })
    expect(await sendProspectEmails(h.deps)).toMatchObject({ sent: 1 })
    expect(h.sent.map((email) => email.subject)).toEqual(['Sujet b'])
  })
})

describe('sendProspectEmails — refusals', () => {
  const late = () => new Date('2026-12-21T17:55:00+01:00')

  it('gives up an address the server refuses for good, without its address in the log (R14)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const refusal = Object.assign(new Error('550 5.1.1 <contact@a.example-p5.fr>: Recipient address rejected'), { responseCode: 550, command: 'RCPT TO' })
    const h = harness({
      now: late,
      mailer: () => ({
        send: async (email) => {
          if (email.to.startsWith('contact@a.')) throw refusal
          h.sent.push(email)
        },
      }),
    })
    expect(await sendProspectEmails(h.deps)).toMatchObject({ status: 'done', sent: 1, failed: 1 })
    expect(h.released[0]).toEqual({ id: 'a', status: 'failed', error: '550 5.1.1 <<adresse>>: Recipient address rejected' })
    expect(warn.mock.calls.flat().join(' ')).not.toContain('@')
    warn.mockRestore()
  })

  it('stops the pass when the server itself fails, and gives the message back', async () => {
    const h = harness({
      now: late,
      mailer: () => ({
        send: async () => {
          throw Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' })
        },
      }),
    })
    expect(await sendProspectEmails(h.deps)).toMatchObject({ status: 'stopped', sent: 0, message: 'connect ETIMEDOUT' })
    expect(h.released).toEqual([{ id: 'a', status: 'validated', error: 'connect ETIMEDOUT' }])
  })

  it('gives a message up after its last attempt', async () => {
    const h = harness({
      now: late,
      claim: async () => MAX_ATTEMPTS,
      mailer: () => ({
        send: async () => {
          throw new Error('421 try later')
        },
      }),
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await sendProspectEmails(h.deps)).toMatchObject({ status: 'done', failed: 2 })
    expect(h.released.map((entry) => entry.status)).toEqual(['failed', 'failed'])
    vi.restoreAllMocks()
  })

  it('marks failed, never resends, a message a dead pass left half sent', async () => {
    const failStale = vi.fn(async () => 1)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const h = harness({ failStale })
    await sendProspectEmails(h.deps)
    expect(failStale).toHaveBeenCalledWith(new Date(NOW.getTime() - 15 * 60 * 1000))
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('prepareMessages', () => {
  it('prepares the day in Paris under the prospecting switch only', async () => {
    const prepare = vi.fn(async () => ({ firstReady: 3, remindersReady: 1, expired: 0, reset: 0 }))
    const outcome = await prepareMessages({ settings: async () => ({ enabled: true, sireneKey: null }), prepare, now: () => new Date('2026-12-20T23:30:00Z') })
    expect(outcome).toEqual({ status: 'done', firstReady: 3, remindersReady: 1, expired: 0, reset: 0 })
    expect(prepare).toHaveBeenCalledWith('2026-12-21')
    expect(await prepareMessages({ settings: async () => ({ enabled: false, sireneKey: 'k' }), prepare, now: () => NOW })).toEqual({ status: 'off' })
  })

  it('says why it failed instead of throwing', async () => {
    const outcome = await prepareMessages({
      settings: async () => ({ enabled: true, sireneKey: 'k' }),
      prepare: async () => {
        throw new Error('base indisponible')
      },
      now: () => NOW,
    })
    expect(outcome).toEqual({ status: 'failed', message: 'base indisponible' })
  })
})

describe('readSendingState — what the console shows', () => {
  it('reads the day from midnight in Paris and the rates over thirty days', async () => {
    const figures = vi.fn(async (since: string) =>
      since.startsWith('2026-12-21')
        ? { sent: 7, bounced: 0, complained: 0, replied: 0, firstSentAt: '2026-12-10T09:00:00Z' }
        : { sent: 90, bounced: 2, complained: 0, replied: 4, firstSentAt: '2026-12-10T09:00:00Z' },
    )
    const state = await readSendingState({ ...harness().deps, figures })
    expect(state).toMatchObject({ off: null, pause: null, cap: 30, sentToday: 7, window: { sent: 90, bounced: 2, replied: 4 } })
    expect(figures.mock.calls.map(([since]) => since).sort()).toEqual(['2026-11-21T00:00:00Z', '2026-12-21T00:00:00+01:00'])
  })

  it('says why nothing leaves, the missing settings before the pause', async () => {
    const pause = async () => ({ reason: 'manual' as const, startedAt: '2026-12-21T08:00:00Z', figures: null })
    expect((await readSendingState({ ...harness().deps, pause })).off).toEqual({ reason: 'paused' })
    expect((await readSendingState({ ...harness().deps, pause, webhookSecret: async () => null })).off).toEqual({ reason: 'no_webhook' })
  })
})
