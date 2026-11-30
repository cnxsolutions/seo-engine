// ─────────────────────────────────────────────────────────────────────────────
// What the server's .env says for each group of « Paramètres »: the fallback of
// decision 25, used for a group nobody saved on the screen. The variable names
// are the ones production already has (.env.example), so nothing changes on the
// server for this lot to work.
// ─────────────────────────────────────────────────────────────────────────────

import type { SettingGroupId, SettingValue, SettingValues } from '@/src/core/domain/settings/groups'

type Env = Readonly<Record<string, string | undefined>>

const VARIABLES: Readonly<Record<SettingGroupId, Readonly<Record<string, string>>>> = {
  email: {
    host: 'SMTP_HOST',
    port: 'SMTP_PORT',
    secure: 'SMTP_SECURE',
    user: 'SMTP_USER',
    password: 'SMTP_PASSWORD',
    from: 'EMAIL_FROM',
    operatorEmail: 'OPERATOR_EMAIL',
  },
  openai: { apiKey: 'OPENAI_API_KEY' },
  anthropic: { apiKey: 'ANTHROPIC_API_KEY' },
  serpapi: { apiKey: 'SERPAPI_KEY' },
  google_oauth: { clientId: 'GOOGLE_CLIENT_ID', clientSecret: 'GOOGLE_CLIENT_SECRET' },
  google_indexing: { credentials: 'GOOGLE_INDEXING_CREDENTIALS' },
}

/** The submission port when SMTP_PORT is absent, as before this lot. */
const DEFAULT_PORT = 587

export function serverValues(group: SettingGroupId, env: Env = process.env): SettingValues {
  const values: Record<string, SettingValue> = {}
  for (const [key, name] of Object.entries(VARIABLES[group])) {
    const raw = env[name]?.trim()
    if (raw) values[key] = raw
  }
  if (group === 'email' && values.host) {
    values.secure = values.secure === 'true'
    const port = values.port === undefined ? DEFAULT_PORT : Number(values.port)
    // An unreadable SMTP_PORT stays text: lib/email/config.ts refuses it by name
    // rather than sending on a port nobody chose.
    if (Number.isInteger(port)) values.port = port
  }
  return values
}
