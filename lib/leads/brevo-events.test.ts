import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readBrevoEvents, recordBrevoEvents, webhookCredential, type EventDeps, type ReportedMessage } from './brevo-events'

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e'
const OTHER = '7c9e6679-7425-40de-944b-e07fc1f90ae7'

describe('readBrevoEvents', () => {
  it('reads one event or a list, by the id the e-mail carried', () => {
    const event = { event: 'hard_bounce', email: 'x@y.fr', 'X-Mailin-custom': `cnx-lead:${ID}` }
    expect(readBrevoEvents(event)).toEqual([{ event: 'hard_bounce', messageId: ID }])
    expect(readBrevoEvents([event, { ...event, event: 'spam', 'X-Mailin-custom': `cnx-lead:${OTHER.toUpperCase()}` }])).toEqual([
      { event: 'hard_bounce', messageId: ID },
      { event: 'spam', messageId: OTHER },
    ])
  })

  it('leaves out what is not about a prospecting e-mail', () => {
    expect(readBrevoEvents({ event: 'hard_bounce', email: 'client@exemple.fr' })).toEqual([])
    expect(readBrevoEvents({ event: 'hard_bounce', 'X-Mailin-custom': 'autre-chose' })).toEqual([])
    expect(readBrevoEvents({ 'X-Mailin-custom': `cnx-lead:${ID}` })).toEqual([])
    expect(readBrevoEvents(null)).toEqual([])
    expect(readBrevoEvents('texte')).toEqual([])
  })
})

function harness(message: ReportedMessage | null, figures = { sent: 100, bounced: 0, complained: 0 }) {
  const calls: string[] = []
  const deps: EventDeps = {
    message: async () => message,
    setOutcome: async (id, outcome) => {
      calls.push(`outcome:${id}:${outcome}`)
    },
    oppose: async (prospect, reason) => {
      calls.push(`oppose:${prospect.id}:${reason}`)
    },
    suppressAddress: async () => {
      calls.push('suppress-address')
    },
    figures: vi.fn(async () => figures),
    pause: async (reason) => {
      calls.push(`pause:${reason}`)
    },
    guardSegments: async () => {
      calls.push('guard-segments')
      return 0
    },
    now: () => new Date('2026-12-21T10:00:00+01:00'),
  }
  return { deps, calls }
}

const SENT: ReportedMessage = { status: 'sent', outcome: null, prospect: { id: 'lead-1', siren: '918000001', email: 'contact@a.fr' } }

describe('recordBrevoEvents (MAIL-6)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('a bounce marks the message and lists the address, never writes it to the log', async () => {
    const { deps, calls } = harness(SENT)
    expect(await recordBrevoEvents([{ event: 'hard_bounce', messageId: ID }], deps)).toEqual({ recorded: 1, ignored: 0, paused: null, segmentsStopped: 0 })
    expect(calls).toEqual([`outcome:${ID}:bounced`, 'suppress-address', 'guard-segments'])
    const logged = [...vi.mocked(console.info).mock.calls, ...vi.mocked(console.warn).mock.calls].flat().join(' ')
    expect(logged).not.toContain('@')
  })

  it('a complaint is an opposition, and the first one pauses the sending', async () => {
    const { deps, calls } = harness(SENT, { sent: 40, bounced: 0, complained: 1 })
    expect(await recordBrevoEvents([{ event: 'spam', messageId: ID }], deps)).toMatchObject({ paused: 'complaints' })
    expect(calls).toEqual([`outcome:${ID}:complained`, 'oppose:lead-1:plainte', 'guard-segments', 'pause:complaints'])
    expect(deps.figures).toHaveBeenCalledWith('2026-11-21T00:00:00Z')
  })

  it('pauses above 3 % of bounces over thirty days', async () => {
    const { deps, calls } = harness(SENT, { sent: 100, bounced: 4, complained: 0 })
    expect(await recordBrevoEvents([{ event: 'hard_bounce', messageId: ID }], deps)).toMatchObject({ paused: 'bounces' })
    expect(calls).toContain('pause:bounces')
  })

  it('Brevo’s own unsubscribe is an opposition, and changes no rate', async () => {
    const { deps, calls } = harness(SENT)
    expect(await recordBrevoEvents([{ event: 'unsubscribed', messageId: ID }], deps)).toEqual({ recorded: 1, ignored: 0, paused: null, segmentsStopped: 0 })
    expect(calls).toEqual(['oppose:lead-1:opposition'])
    expect(deps.figures).not.toHaveBeenCalled()
  })

  it('ignores the events that track, and the messages it does not know', async () => {
    const tracked = harness(SENT)
    expect(await recordBrevoEvents([{ event: 'opened', messageId: ID }, { event: 'click', messageId: ID }], tracked.deps)).toEqual({
      recorded: 0,
      ignored: 2,
      paused: null,
      segmentsStopped: 0,
    })
    const unknown = harness(null)
    expect(await recordBrevoEvents([{ event: 'hard_bounce', messageId: ID }], unknown.deps)).toMatchObject({ recorded: 0, ignored: 1 })
    expect([...tracked.calls, ...unknown.calls]).toEqual([])
  })

  it('a bounce does not overwrite an answer; a complaint does', async () => {
    const replied: ReportedMessage = { ...SENT, outcome: 'replied' }
    const bounce = harness(replied)
    await recordBrevoEvents([{ event: 'hard_bounce', messageId: ID }], bounce.deps)
    expect(bounce.calls).toEqual(['suppress-address'])
    const spam = harness(replied)
    await recordBrevoEvents([{ event: 'spam', messageId: ID }], spam.deps)
    expect(spam.calls[0]).toBe(`outcome:${ID}:complained`)
  })

  it('a prospect already without an address is not opposed twice', async () => {
    const { deps, calls } = harness({ ...SENT, prospect: { ...SENT.prospect, email: null } })
    await recordBrevoEvents([{ event: 'spam', messageId: ID }], deps)
    expect(calls).toEqual([`outcome:${ID}:complained`, 'guard-segments'])
  })

  it('a bounce does not overwrite a client or a refusal either', async () => {
    for (const outcome of ['client', 'declined'] as const) {
      const { deps, calls } = harness({ ...SENT, outcome })
      await recordBrevoEvents([{ event: 'hard_bounce', messageId: ID }], deps)
      expect(calls, outcome).toEqual(['suppress-address'])
    }
  })

  it('tells how many automatic segments went back to the operator', async () => {
    const { deps } = harness(SENT, { sent: 100, bounced: 0, complained: 0 })
    deps.guardSegments = async () => 1
    expect(await recordBrevoEvents([{ event: 'spam', messageId: ID }], deps)).toMatchObject({ segmentsStopped: 1 })
  })
})

describe('webhookCredential', () => {
  const basic = (value: string) => `Basic ${Buffer.from(value).toString('base64')}`

  it('reads the password of a Basic header, or a Bearer token', () => {
    expect(webhookCredential(basic('brevo:un-secret-assez-long-pour-brevo'))).toBe('un-secret-assez-long-pour-brevo')
    expect(webhookCredential(basic(':mot:de:passe'))).toBe('mot:de:passe')
    expect(webhookCredential('Bearer un-jeton')).toBe('un-jeton')
    expect(webhookCredential('bearer un-jeton')).toBe('un-jeton')
  })

  it('refuses anything else', () => {
    for (const header of [null, '', 'Bearer', 'Basic', basic('sans-deux-points'), basic('brevo:'), 'Digest abc', 'un-secret']) {
      expect(webhookCredential(header), String(header)).toBeNull()
    }
  })
})
