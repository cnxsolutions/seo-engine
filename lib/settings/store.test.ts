import { randomBytes } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sealSettings } from './crypto'
import type { SettingsRepository, SettingsRow } from './repository'
import { createSettingsStore, SETTINGS_TTL_MS } from './store'

const KEY = randomBytes(32)
const ENV = {
  SETTINGS_ENCRYPTION_KEY: KEY.toString('base64'),
  OPENAI_API_KEY: 'sk-serveur',
  SMTP_HOST: 'smtp.serveur.test',
  SMTP_USER: 'u',
  SMTP_PASSWORD: 'p',
}

function fakeRepository(rows: SettingsRow[]) {
  const readAll = vi.fn(async () => rows)
  const repository: SettingsRepository = { readAll, save: vi.fn(), remove: vi.fn() }
  return { repository, readAll, rows }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('createSettingsStore', () => {
  it('prend l’écran quand une ligne existe, le serveur sinon, groupe par groupe', async () => {
    const { repository } = fakeRepository([
      { group: 'openai', payload: sealSettings(KEY, 'openai', { apiKey: 'sk-ecran' }), updatedAt: '2026-11-30T10:00:00Z' },
    ])
    const settings = await createSettingsStore({ repository, env: ENV, now: () => 0 }).read()
    expect(settings.openai).toMatchObject({ source: 'screen', values: { apiKey: 'sk-ecran' } })
    expect(settings.email).toMatchObject({ source: 'server', values: { host: 'smtp.serveur.test', port: 587, secure: false } })
    expect(settings.anthropic).toMatchObject({ source: 'none' })
  })

  it('garde une minute, puis relit ; « forget » relit tout de suite', async () => {
    const { repository, readAll } = fakeRepository([])
    let now = 0
    const store = createSettingsStore({ repository, env: ENV, now: () => now })
    await store.read()
    await store.read()
    expect(readAll).toHaveBeenCalledTimes(1)
    now = SETTINGS_TTL_MS + 1
    await store.read()
    expect(readAll).toHaveBeenCalledTimes(2)
    store.forget()
    await store.read()
    expect(readAll).toHaveBeenCalledTimes(3)
  })

  it('une seule lecture pour des appels simultanés', async () => {
    const { repository, readAll } = fakeRepository([])
    const store = createSettingsStore({ repository, env: ENV, now: () => 0 })
    await Promise.all([store.read(), store.read(), store.read()])
    expect(readAll).toHaveBeenCalledTimes(1)
  })

  it('un groupe illisible (autre clé) prend les valeurs du serveur et le dit, une fois', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { repository } = fakeRepository([
      { group: 'openai', payload: sealSettings(randomBytes(32), 'openai', { apiKey: 'sk-ecran' }), updatedAt: '2026-11-30T10:00:00Z' },
    ])
    let now = 0
    const store = createSettingsStore({ repository, env: ENV, now: () => now })
    expect((await store.read()).openai).toMatchObject({ source: 'server', unreadable: true, values: { apiKey: 'sk-serveur' } })
    now = SETTINGS_TTL_MS + 1
    await store.read()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('sans clé de chiffrement, l’écran est illisible et le serveur s’applique', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { repository } = fakeRepository([
      { group: 'openai', payload: sealSettings(KEY, 'openai', { apiKey: 'sk-ecran' }), updatedAt: '2026-11-30T10:00:00Z' },
    ])
    const withoutKey = { ...ENV, SETTINGS_ENCRYPTION_KEY: undefined }
    const settings = await createSettingsStore({ repository, env: withoutKey, now: () => 0 }).read()
    expect(settings.openai).toMatchObject({ source: 'server', unreadable: true })
  })

  it('une base injoignable garde les dernières valeurs, et sans elles, celles du serveur', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const rows: SettingsRow[] = [{ group: 'openai', payload: sealSettings(KEY, 'openai', { apiKey: 'sk-ecran' }), updatedAt: '2026-11-30T10:00:00Z' }]
    let down = false
    const repository: SettingsRepository = {
      readAll: vi.fn(async () => {
        if (down) throw new Error('base injoignable')
        return rows
      }),
      save: vi.fn(),
      remove: vi.fn(),
    }
    let now = 0
    const store = createSettingsStore({ repository, env: ENV, now: () => now })
    await store.read()
    down = true
    now = SETTINGS_TTL_MS + 1
    expect((await store.read()).openai).toMatchObject({ source: 'screen', values: { apiKey: 'sk-ecran' } })

    const cold = createSettingsStore({ repository, env: ENV, now: () => 0 })
    expect((await cold.read()).openai).toMatchObject({ source: 'server', values: { apiKey: 'sk-serveur' } })
  })
})
