import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { openSettings, readMasterKey, sealSettings } from './crypto'

const KEY = randomBytes(32)
const VALUES = { host: 'smtp.example.test', port: 465, secure: true, password: 'motdepasse' }

describe('readMasterKey', () => {
  it('lit 32 octets en base64', () => {
    const result = readMasterKey({ SETTINGS_ENCRYPTION_KEY: KEY.toString('base64') })
    expect(result.ok && result.key.equals(KEY)).toBe(true)
  })

  it('dit pourquoi elle manque ou ne convient pas', () => {
    expect(readMasterKey({})).toEqual({ ok: false, reason: expect.stringContaining('n’est pas posée') })
    expect(readMasterKey({ SETTINGS_ENCRYPTION_KEY: randomBytes(16).toString('base64') }))
      .toEqual({ ok: false, reason: expect.stringContaining('32 octets') })
  })
})

describe('sealSettings / openSettings', () => {
  it('rend ce qui a été chiffré, et rien de lisible entre les deux', () => {
    const payload = sealSettings(KEY, 'email', VALUES)
    expect(payload).not.toContain('motdepasse')
    expect(payload).not.toContain('smtp.example.test')
    expect(openSettings(KEY, 'email', payload)).toEqual(VALUES)
  })

  it('chiffre deux fois la même chose différemment', () => {
    expect(sealSettings(KEY, 'email', VALUES)).not.toBe(sealSettings(KEY, 'email', VALUES))
  })

  it('refuse une autre clé, un autre groupe, un contenu altéré', () => {
    const payload = sealSettings(KEY, 'openai', { apiKey: 'sk-secret' })
    expect(() => openSettings(randomBytes(32), 'openai', payload)).toThrow()
    expect(() => openSettings(KEY, 'anthropic', payload)).toThrow()
    const [version, nonce, tag, body] = payload.split('.')
    const flipped = Buffer.from(body, 'base64')
    flipped[0] ^= 1
    expect(() => openSettings(KEY, 'openai', [version, nonce, tag, flipped.toString('base64')].join('.'))).toThrow()
    expect(() => openSettings(KEY, 'openai', 'pas.un.chiffre')).toThrow()
  })
})
