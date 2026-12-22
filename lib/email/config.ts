// ─────────────────────────────────────────────────────────────────────────────
// Where the e-mails leave from — and when they must not
// docs/cadrage.md decisions 17, 22 and 25, .env.example
// ─────────────────────────────────────────────────────────────────────────────
//
// The SMTP account, the sender and CNX's address come from « Paramètres » when
// they were saved there, from the server's SMTP_* otherwise
// (lib/settings/store.ts). The links point to APP_PUBLIC_URL, which stays on
// the server: it is the address of this deployment, not a setting.
//
// Outside production, only a loopback SMTP is accepted — the Mailpit of the
// local Supabase (127.0.0.1:54325), whatever the screen or `.env.local` says. A
// laptop that borrowed the production SMTP would otherwise write to real
// clients while the VPS does the same: decision 17 says « en local, aucun envoi
// réel », and this is where it holds.
//
// A missing or refused setting is not an error to throw every two minutes: the
// result says why nothing leaves, and the sender writes it once in the log.

import type { SettingValue, SettingValues } from '@/src/core/domain/settings/groups'

export interface SmtpSettings {
  host: string
  port: number
  secure: boolean
  auth: { user: string; pass: string } | null
}

export interface EmailConfig {
  smtp: SmtpSettings
  /** « CNX Solutions <contact@cnx-solutions.fr> » unless the e-mail settings name another sender. */
  from: string
  /** Where « a request is waiting for you » goes; null: no such e-mail. */
  operatorEmail: string | null
  /** The origin the links of an e-mail point to, without a trailing slash. */
  publicUrl: string
}

export type EmailConfigResult = { ok: true; config: EmailConfig } | { ok: false; reason: string }

export const DEFAULT_FROM = 'CNX Solutions <contact@cnx-solutions.fr>'
const LOCAL_PUBLIC_URL = 'http://localhost:3000'
const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1'])

type Env = Readonly<Record<string, string | undefined>>

/**
 * The configuration, from the e-mail group's values (`lib/settings/values.ts`
 * `emailValues()`) and the deployment's environment.
 */
export function readEmailConfig(values: SettingValues, env: Env = process.env): EmailConfigResult {
  const production = env.NODE_ENV === 'production'
  const host = text(values.host)
  if (!host) return { ok: false, reason: 'aucun serveur d’envoi configuré (Paramètres, E-mails) : aucun e-mail ne part.' }
  if (!production && !LOOPBACK.has(host)) {
    return { ok: false, reason: `hors production, seul un serveur d’envoi local est accepté (Mailpit, 127.0.0.1:54325), pas ${host}.` }
  }

  const port = typeof values.port === 'number' ? values.port : Number(values.port ?? 587)
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return { ok: false, reason: `port du serveur d’envoi invalide : ${String(values.port)}.` }

  const user = text(values.user)
  const pass = typeof values.password === 'string' && values.password !== '' ? values.password : null
  if (Boolean(user) !== Boolean(pass)) return { ok: false, reason: 'l’identifiant et le mot de passe du serveur d’envoi vont ensemble.' }

  const publicUrl = readPublicUrl(env)
  if (!publicUrl.ok) return publicUrl

  return {
    ok: true,
    config: {
      smtp: {
        host,
        port,
        // 465 is implicit TLS; 587 and 25 upgrade with STARTTLS.
        secure: values.secure === true || values.secure === 'true' || port === 465,
        auth: user && pass ? { user, pass } : null,
      },
      from: text(values.from) || DEFAULT_FROM,
      operatorEmail: text(values.operatorEmail) || null,
      publicUrl: publicUrl.url,
    },
  }
}

/** The origin the e-mails' links point to: APP_PUBLIC_URL, https in production, localhost:3000 otherwise. */
export function readPublicUrl(env: Env = process.env): { ok: true; url: string } | { ok: false; reason: string } {
  const production = env.NODE_ENV === 'production'
  const url = (env.APP_PUBLIC_URL?.trim() || (production ? '' : LOCAL_PUBLIC_URL)).replace(/\/+$/, '')
  if (!url) return { ok: false, reason: 'APP_PUBLIC_URL absente du serveur : les liens des e-mails seraient faux.' }
  if (production && !url.startsWith('https://')) return { ok: false, reason: 'APP_PUBLIC_URL doit commencer par https:// en production.' }
  return { ok: true, url }
}

function text(value: SettingValue | undefined): string {
  return typeof value === 'string' ? value.trim() : ''
}
