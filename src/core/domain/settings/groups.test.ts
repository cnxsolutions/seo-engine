import { describe, expect, it } from 'vitest'
import {
  describeGroup,
  hasFixedDestination,
  isSettingGroupId,
  parseServiceAccount,
  prepareSave,
  resolveGroup,
  SETTING_GROUP_IDS,
  SETTING_GROUPS,
  type SettingValues,
} from './groups'

const SMTP: SettingValues = {
  host: 'smtp.example.test',
  port: 465,
  secure: true,
  user: 'contact@cnx.test',
  password: 'motdepasse',
  from: 'CNX <contact@cnx.test>',
  operatorEmail: 'contact@cnx.test',
}

const SERVICE_ACCOUNT = JSON.stringify({
  type: 'service_account',
  client_email: 'indexation@projet.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----\n',
})

describe('les groupes', () => {
  it('connaît ses huit groupes, et rien d’autre', () => {
    expect(SETTING_GROUP_IDS).toEqual(['email', 'openai', 'anthropic', 'serpapi', 'google_oauth', 'google_indexing', 'prospection', 'pagespeed', 'prospection_email'])
    expect(isSettingGroupId('openai')).toBe(true)
    expect(isSettingGroupId('toString')).toBe(false)
    expect(isSettingGroupId('supabase')).toBe(false)
  })

  it('seuls les deux serveurs d’envoi et la connexion Google ont une destination modifiable', () => {
    expect(SETTING_GROUP_IDS.filter((id) => !hasFixedDestination(id))).toEqual(['email', 'google_oauth', 'prospection_email'])
    expect(SETTING_GROUPS.email.fields.filter((field) => field.destination).map((field) => field.key)).toEqual(['host', 'port', 'secure', 'user'])
    expect(SETTING_GROUPS.prospection_email.fields.filter((field) => field.destination).map((field) => field.key)).toEqual(['host', 'port', 'secure', 'user'])
  })

  it('une clé SMTP du démarchage ne suit pas un serveur saisi après elle (§ 4.2)', () => {
    const previous = {
      host: 'smtp-relay.brevo.com', port: 587, secure: false, user: 'compte@brevo', password: 'cle-smtp-du-demarchage',
      from: '', webhookSecret: 'secret-du-webhook-assez-long-0001',
    }
    const moved = prepareSave('prospection_email', previous, { ...previous, host: 'smtp.ailleurs.test', password: '', webhookSecret: '' })
    expect(moved).toEqual({ ok: false, refusal: { code: 'secret_again', field: 'password' } })
    const kept = prepareSave('prospection_email', previous, { ...previous, from: 'CNX <contact@cnx-solutions.fr>', password: '', webhookSecret: '' })
    expect(kept).toMatchObject({ ok: true, values: { password: 'cle-smtp-du-demarchage', webhookSecret: 'secret-du-webhook-assez-long-0001' } })
  })
})

describe('resolveGroup — un groupe vient d’un seul côté', () => {
  it('prend l’écran quand il a des valeurs, sans rien emprunter au serveur', () => {
    const screen = { values: { host: 'smtp.ecran.test', port: 587, secure: false }, updatedAt: '2026-11-30T10:00:00Z' }
    const resolved = resolveGroup('email', screen, SMTP)
    expect(resolved).toMatchObject({ source: 'screen', updatedAt: '2026-11-30T10:00:00Z' })
    expect(resolved.values).toEqual(screen.values)
    expect(resolved.values.password).toBeUndefined()
  })

  it('prend le serveur sinon, s’il est complet', () => {
    expect(resolveGroup('email', null, SMTP)).toMatchObject({ source: 'server', values: SMTP, updatedAt: null })
  })

  it('un serveur incomplet ne vaut rien', () => {
    expect(resolveGroup('email', null, { port: 587 })).toMatchObject({ source: 'none', values: {} })
    expect(resolveGroup('openai', null, { apiKey: '  ' })).toMatchObject({ source: 'none' })
  })

  it('garde la trace d’un écran illisible', () => {
    expect(resolveGroup('openai', null, { apiKey: 'sk-serveur' }, true)).toMatchObject({ source: 'server', unreadable: true })
  })
})

describe('prepareSave — un secret ne part que vers la destination pour laquelle il a été saisi', () => {
  it('un premier enregistrement saisit tous les secrets, même si le serveur en a', () => {
    expect(prepareSave('email', null, { ...SMTP, password: '' })).toEqual({ ok: false, refusal: { code: 'missing', field: 'password' } })
    expect(prepareSave('email', null, SMTP)).toEqual({ ok: true, values: SMTP })
  })

  it('un secret laissé vide garde celui de l’écran quand la destination ne change pas', () => {
    const result = prepareSave('email', SMTP, { ...SMTP, password: '', operatorEmail: 'autre@cnx.test' })
    expect(result).toEqual({ ok: true, values: { ...SMTP, operatorEmail: 'autre@cnx.test' } })
  })

  it('un autre serveur, un autre port, un autre chiffrement ou un autre identifiant : le mot de passe se ressaisit', () => {
    const changes: SettingValues[] = [{ host: 'smtp.ailleurs.test' }, { port: 25 }, { secure: false }, { user: 'autre@cnx.test' }]
    for (const change of changes) {
      expect(prepareSave('email', SMTP, { ...SMTP, ...change, password: '' }))
        .toEqual({ ok: false, refusal: { code: 'secret_again', field: 'password' } })
    }
  })

  it('un autre client Google : son secret se ressaisit', () => {
    const previous = { clientId: 'ancien.apps.googleusercontent.com', clientSecret: 'GOCSPX-ancien' }
    expect(prepareSave('google_oauth', previous, { clientId: 'nouveau.apps.googleusercontent.com', clientSecret: '' }))
      .toEqual({ ok: false, refusal: { code: 'secret_again', field: 'clientSecret' } })
    expect(prepareSave('google_oauth', previous, { clientId: previous.clientId, clientSecret: '' }))
      .toEqual({ ok: true, values: previous })
  })

  it('une clé d’IA laissée vide garde la précédente, une clé saisie la remplace', () => {
    expect(prepareSave('openai', { apiKey: 'sk-ancienne' }, { apiKey: '' })).toEqual({ ok: true, values: { apiKey: 'sk-ancienne' } })
    expect(prepareSave('openai', { apiKey: 'sk-ancienne' }, { apiKey: ' sk-nouvelle ' })).toEqual({ ok: true, values: { apiKey: 'sk-nouvelle' } })
    expect(prepareSave('openai', null, { apiKey: '' })).toEqual({ ok: false, refusal: { code: 'missing', field: 'apiKey' } })
  })

  it('le mot de passe SMTP n’est requis qu’avec un identifiant', () => {
    const local = { host: '127.0.0.1', port: 54325, secure: false }
    expect(prepareSave('email', null, { ...local, user: '', password: '' })).toEqual({ ok: true, values: local })
  })

  it('un champ requis manquant est refusé', () => {
    expect(prepareSave('email', null, { port: 587, secure: false })).toEqual({ ok: false, refusal: { code: 'missing', field: 'host' } })
  })
})

describe('describeGroup — ce que voit le navigateur', () => {
  it('ne rend jamais un secret, seulement s’il est posé', () => {
    const view = describeGroup(resolveGroup('email', { values: SMTP, updatedAt: '2026-11-30T10:00:00Z' }, {}))
    expect(JSON.stringify(view)).not.toContain('motdepasse')
    expect(view.fields.find((field) => field.key === 'password')).toEqual({ key: 'password', kind: 'secret', set: true, hint: null })
    expect(view.fields.find((field) => field.key === 'host')).toEqual({ key: 'host', kind: 'text', value: 'smtp.example.test' })
  })

  it('montre les quatre derniers caractères d’une longue clé, pas d’un mot de passe', () => {
    const key = 'sk-proj-abcdefghijklmnopqrstuvwxyz3f9a'
    const view = describeGroup(resolveGroup('openai', null, { apiKey: key }))
    expect(view.fields).toEqual([{ key: 'apiKey', kind: 'secret', set: true, hint: '…3f9a' }])
    expect(JSON.stringify(view)).not.toContain('abcdefgh')
  })

  it('montre l’adresse du compte de service Google, jamais sa clé privée', () => {
    const view = describeGroup(resolveGroup('google_indexing', null, { credentials: SERVICE_ACCOUNT }))
    expect(view.fields).toEqual([{ key: 'credentials', kind: 'secret_json', set: true, hint: 'indexation@projet.iam.gserviceaccount.com' }])
    expect(JSON.stringify(view)).not.toContain('PRIVATE KEY')
  })

  it('un groupe non configuré dit seulement qu’il manque', () => {
    expect(describeGroup(resolveGroup('serpapi', null, {}))).toEqual({
      id: 'serpapi', source: 'none', updatedAt: null, unreadable: false,
      fields: [{ key: 'apiKey', kind: 'secret', set: false, hint: null }],
    })
  })
})

describe('parseServiceAccount', () => {
  it('reconnaît le JSON d’un compte de service, refuse le reste', () => {
    expect(parseServiceAccount(SERVICE_ACCOUNT)?.client_email).toBe('indexation@projet.iam.gserviceaccount.com')
    expect(parseServiceAccount('{"client_email":"x@y.z"}')).toBeNull()
    expect(parseServiceAccount('pas du json')).toBeNull()
    expect(parseServiceAccount('{"client_email":"sans-arobase","private_key":"-----BEGIN PRIVATE KEY-----"}')).toBeNull()
  })
})
