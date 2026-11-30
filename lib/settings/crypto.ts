// ─────────────────────────────────────────────────────────────────────────────
// The settings saved from « Paramètres » are encrypted before they reach the
// database — decision 24 (docs/cadrage.md). A backup, a Supabase dashboard
// session or a leaked service key shows ciphertext, never an SMTP password or an
// API key.
//
// AES-256-GCM, a fresh nonce per write, the group's name as associated data: a
// payload copied from one group's row into another's does not decrypt. The key
// is SETTINGS_ENCRYPTION_KEY, 32 random bytes in base64 (`openssl rand -base64
// 32`), and it stays in the server's .env: it is the one setting the screen can
// never hold, since the screen's values are locked with it.
// ─────────────────────────────────────────────────────────────────────────────

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import type { SettingGroupId, SettingValues } from '@/src/core/domain/settings/groups'

const ALGORITHM = 'aes-256-gcm'
const VERSION = 'v1'
const NONCE_BYTES = 12

export type MasterKeyResult = { ok: true; key: Buffer } | { ok: false; reason: string }

export function readMasterKey(env: Readonly<Record<string, string | undefined>> = process.env): MasterKeyResult {
  const raw = env.SETTINGS_ENCRYPTION_KEY?.trim()
  if (!raw) return { ok: false, reason: 'la clé de chiffrement des paramètres n’est pas posée sur le serveur' }
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) return { ok: false, reason: 'la clé de chiffrement des paramètres ne fait pas 32 octets' }
  return { ok: true, key }
}

export function sealSettings(key: Buffer, group: SettingGroupId, values: SettingValues): string {
  const nonce = randomBytes(NONCE_BYTES)
  const cipher = createCipheriv(ALGORITHM, key, nonce)
  cipher.setAAD(Buffer.from(group, 'utf8'))
  const body = Buffer.concat([cipher.update(JSON.stringify(values), 'utf8'), cipher.final()])
  return [VERSION, nonce.toString('base64'), cipher.getAuthTag().toString('base64'), body.toString('base64')].join('.')
}

/** Throws when the payload was written with another key, for another group, or altered. */
export function openSettings(key: Buffer, group: SettingGroupId, payload: string): SettingValues {
  const [version, nonce, tag, body] = payload.split('.')
  if (version !== VERSION || !nonce || !tag || !body) throw new Error('format de paramètres inconnu')
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(nonce, 'base64'))
  decipher.setAAD(Buffer.from(group, 'utf8'))
  decipher.setAuthTag(Buffer.from(tag, 'base64'))
  const plain = Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]).toString('utf8')
  const values: unknown = JSON.parse(plain)
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('paramètres illisibles')
  return values as SettingValues
}
