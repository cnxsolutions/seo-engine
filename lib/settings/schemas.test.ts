import { describe, expect, it } from 'vitest'
import { parseGroupInput } from './schemas'

describe('parseGroupInput — Prospection', () => {
  it('garde les activités prioritaires saisies (perdues avant P5)', () => {
    expect(parseGroupInput('prospection', { values: { enabled: true, sireneKey: '', priorityActivities: '43, 71.11Z' } })).toEqual({
      ok: true,
      values: { enabled: true, sireneKey: '', priorityActivities: '43, 71.11Z' },
    })
  })

  it('refuse une activité qui n est pas un code', () => {
    expect(parseGroupInput('prospection', { values: { enabled: true, sireneKey: '', priorityActivities: '43, plomberie' } })).toEqual({
      ok: false,
      field: 'priorityActivities',
    })
  })
})

describe('parseGroupInput — Envoi de la prospection', () => {
  const values = {
    host: 'smtp-relay.brevo.com',
    port: 587,
    secure: false,
    user: 'compte@smtp-brevo.com',
    password: '',
    from: '',
    webhookSecret: '',
  }

  it('accepte un secret vide (garder l actuel) ou long, refuse un secret court', () => {
    expect(parseGroupInput('prospection_email', { values })).toMatchObject({ ok: true })
    expect(parseGroupInput('prospection_email', { values: { ...values, webhookSecret: 'x'.repeat(24) } })).toMatchObject({ ok: true })
    expect(parseGroupInput('prospection_email', { values: { ...values, webhookSecret: 'court' } })).toEqual({ ok: false, field: 'webhookSecret' })
  })

  it('exige l identifiant SMTP, que Brevo demande toujours', () => {
    expect(parseGroupInput('prospection_email', { values: { ...values, user: ' ' } })).toEqual({ ok: false, field: 'user' })
  })
})
