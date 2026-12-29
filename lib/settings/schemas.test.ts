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

describe('parseGroupInput — les cabinets comptables installés (P9e)', () => {
  const values = { enabled: true, sireneKey: '', priorityActivities: '' }

  it('garde les départements saisis, et refuse ce qui n en est pas un', () => {
    expect(parseGroupInput('prospection', { values: { ...values, accountantDepartments: '10, 2A' } })).toEqual({
      ok: true,
      values: { ...values, accountantDepartments: '10, 2A' },
    })
    expect(parseGroupInput('prospection', { values: { ...values, accountantDepartments: '10, Marne' } })).toEqual({ ok: false, field: 'accountantDepartments' })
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

  it('garde la signature, et refuse ce qui n est pas un numero (P9c)', () => {
    const signed = { ...values, signatureName: 'Camille', signaturePhone: '01 23 45 67 89' }
    expect(parseGroupInput('prospection_email', { values: signed })).toEqual({ ok: true, values: signed })
    expect(parseGroupInput('prospection_email', { values: { ...signed, signaturePhone: '01 23' } })).toEqual({ ok: false, field: 'signaturePhone' })
  })

  it('exige l identifiant SMTP, que Brevo demande toujours', () => {
    expect(parseGroupInput('prospection_email', { values: { ...values, user: ' ' } })).toEqual({ ok: false, field: 'user' })
  })
})
