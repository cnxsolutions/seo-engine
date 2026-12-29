import { randomBytes } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SettingGroupId } from '@/src/core/domain/settings/groups'
import type { SettingsRepository, SettingsRow } from './repository'
import { candidateValues, readSettingsScreen, revertGroup, saveGroup, type SettingsServiceDeps } from './service'
import { createSettingsStore } from './store'

const ENV = {
  SETTINGS_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  SMTP_HOST: 'smtp.serveur.test',
  SMTP_USER: 'serveur',
  SMTP_PASSWORD: 'mot-de-passe-du-serveur',
  GOOGLE_REDIRECT_URI: 'https://seo.cnx-solutions.fr/api/google/callback',
}

const SMTP = {
  host: 'smtp.ecran.test',
  port: 465,
  secure: true,
  user: 'contact@cnx.test',
  password: 'mot-de-passe-de-l-ecran',
  from: '',
  operatorEmail: 'contact@cnx.test',
}

let rows: Map<SettingGroupId, SettingsRow>
let deps: SettingsServiceDeps

function build(env: Record<string, string | undefined>): SettingsServiceDeps {
  const repository: SettingsRepository = {
    readAll: async () => [...rows.values()],
    save: async (group, payload) => {
      const updatedAt = '2026-11-30T10:00:00.000Z'
      rows.set(group, { group, payload, updatedAt })
      return updatedAt
    },
    remove: async (group) => {
      rows.delete(group)
    },
  }
  return { repository, env, store: createSettingsStore({ repository, env, now: () => 0 }) }
}

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined)
  rows = new Map()
  deps = build(ENV)
})

describe('saveGroup', () => {
  it('enregistre chiffré, et le moteur s’en sert aussitôt', async () => {
    const outcome = await saveGroup('email', { values: SMTP }, deps)
    expect(outcome).toMatchObject({ ok: true, view: { source: 'screen', updatedAt: '2026-11-30T10:00:00.000Z' } })
    expect(rows.get('email')?.payload).not.toContain('mot-de-passe-de-l-ecran')
    expect((await deps.store.read()).email.values).toMatchObject({ host: 'smtp.ecran.test', password: 'mot-de-passe-de-l-ecran' })
  })

  it('ne rend jamais le secret dans sa réponse', async () => {
    const outcome = await saveGroup('email', { values: SMTP }, deps)
    expect(JSON.stringify(outcome)).not.toContain('mot-de-passe-de-l-ecran')
  })

  it('un premier enregistrement ne reprend pas le mot de passe du serveur', async () => {
    const outcome = await saveGroup('email', { values: { ...SMTP, host: 'smtp.serveur.test', user: 'serveur', password: '' } }, deps)
    expect(outcome).toEqual({ ok: false, status: 400, field: 'password', message: 'Saisissez « Mot de passe ».' })
  })

  it('garde le mot de passe pour la même destination, le refuse pour une autre', async () => {
    await saveGroup('email', { values: SMTP }, deps)
    expect(await saveGroup('email', { values: { ...SMTP, password: '', operatorEmail: 'autre@cnx.test' } }, deps)).toMatchObject({ ok: true })
    expect((await deps.store.read()).email.values.password).toBe('mot-de-passe-de-l-ecran')

    const moved = await saveGroup('email', { values: { ...SMTP, host: 'smtp.ailleurs.test', password: '' } }, deps)
    expect(moved).toMatchObject({ ok: false, status: 400, field: 'password' })
    expect(moved.ok === false && moved.message).toContain('Saisissez de nouveau « Mot de passe »')
  })

  it('refuse un format invalide en nommant le champ', async () => {
    expect(await saveGroup('email', { values: { ...SMTP, operatorEmail: 'pas-une-adresse' } }, deps))
      .toEqual({ ok: false, status: 400, field: 'operatorEmail', message: '« Adresse de CNX » n’a pas le format attendu.' })
    expect(await saveGroup('email', { values: { ...SMTP, host: 'https://smtp.test' } }, deps)).toMatchObject({ field: 'host' })
    expect(await saveGroup('google_oauth', { values: { clientId: 'n-importe-quoi', clientSecret: 's' } }, deps)).toMatchObject({ field: 'clientId' })
    expect(await saveGroup('google_indexing', { values: { credentials: '{"pas":"un compte"}' } }, deps)).toMatchObject({ field: 'credentials' })
    expect(await saveGroup('openai', { values: { apiKey: 'sk-coupée en deux' } }, deps)).toMatchObject({ field: 'apiKey' })
    expect(await saveGroup('openai', null, deps)).toMatchObject({ ok: false, status: 400 })
  })

  it('reste fermé sans clé de chiffrement', async () => {
    const withoutKey = { ...ENV, SETTINGS_ENCRYPTION_KEY: undefined }
    expect(await saveGroup('openai', { values: { apiKey: 'sk-x' } }, build(withoutKey))).toMatchObject({ ok: false, status: 503 })
  })
})

describe('revertGroup', () => {
  it('efface l’écran : le serveur reprend la main', async () => {
    await saveGroup('email', { values: SMTP }, deps)
    expect(await revertGroup('email', deps)).toMatchObject({ ok: true, view: { source: 'server' } })
    expect(rows.has('email')).toBe(false)
    expect((await deps.store.read()).email.values).toMatchObject({ host: 'smtp.serveur.test' })
  })
})

describe('candidateValues — une vérification passe par la même porte', () => {
  it('ne prête pas le mot de passe enregistré à un autre serveur', async () => {
    await saveGroup('email', { values: SMTP }, deps)
    expect(await candidateValues('email', { values: { ...SMTP, host: 'smtp.pirate.test', password: '' } }, deps))
      .toMatchObject({ ok: false, field: 'password' })
    expect(await candidateValues('email', { values: { ...SMTP, password: '' } }, deps))
      .toMatchObject({ ok: true, values: { password: 'mot-de-passe-de-l-ecran' } })
  })
})

describe('candidateValues — vérifier la clé en service sans la ressaisir', () => {
  it('prête la clé du serveur à une vérification quand elle ne peut aller ailleurs', async () => {
    const withKey = build({ ...ENV, OPENAI_API_KEY: 'sk-du-serveur' })
    expect(await candidateValues('openai', { values: { apiKey: '' } }, withKey, 'check'))
      .toEqual({ ok: true, values: { apiKey: 'sk-du-serveur' } })
    expect(await candidateValues('openai', { values: { apiKey: '' } }, withKey, 'save')).toMatchObject({ ok: false, field: 'apiKey' })
  })

  it('jamais le mot de passe SMTP du serveur, même pour une vérification', async () => {
    expect(await candidateValues('email', { values: { ...SMTP, host: 'smtp.serveur.test', user: 'serveur', password: '' } }, deps, 'check'))
      .toMatchObject({ ok: false, field: 'password' })
  })
})

describe('readSettingsScreen', () => {
  it('décrit les neuf groupes sans aucun secret, avec l’adresse de retour Google', async () => {
    await saveGroup('openai', { values: { apiKey: 'sk-proj-0123456789abcdefghijwxyz' } }, deps)
    const screen = await readSettingsScreen(deps)
    expect(screen.groups.map((group) => [group.id, group.source])).toEqual([
      ['email', 'server'], ['openai', 'screen'], ['anthropic', 'none'], ['serpapi', 'none'], ['google_oauth', 'none'], ['google_indexing', 'none'],
      ['prospection', 'none'], ['pagespeed', 'none'], ['prospection_email', 'none'],
    ])
    expect(screen.canSave).toBe(true)
    expect(screen.googleRedirectUri).toBe('https://seo.cnx-solutions.fr/api/google/callback')
    const serialized = JSON.stringify(screen)
    expect(serialized).not.toContain('mot-de-passe-du-serveur')
    expect(serialized).not.toContain('0123456789abcdefghij')
    expect(serialized).toContain('…wxyz')
  })
})
