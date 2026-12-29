// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the links a prospect is given
// docs/cadrage-leads.md AUD-3, MAIL-2, MAIL-3, § 4.1 (P4)
// ─────────────────────────────────────────────────────────────────────────────
//
// Always on the prospecting name: the public pages open there and nowhere else
// (lib/leads/gate.ts). That name is the engine's own with its first label
// swapped — APP_PUBLIC_URL `https://seo.cnx-solutions.fr` gives
// `https://leads.cnx-solutions.fr`, `http://localhost:3000` gives
// `http://leads.localhost:3000` — so no second address has to be configured
// and drift.
//
// The tokens are 256 random bits in base64url (43 characters), drawn by the
// server: unguessable, and inside the alphabet the gate accepts.

import { LEADS_PRIVACY_PATH } from './gate'

const TOKEN = /^[A-Za-z0-9_-]{43}$/

/** A new token for a page of a prospect. */
export function newLeadToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Buffer.from(bytes).toString('base64url')
}

export function isLeadToken(value: string): boolean {
  return TOKEN.test(value)
}

/** The origin of the prospecting name, from the engine's public URL. */
export function leadsOrigin(appPublicUrl: string): string {
  const url = new URL(appPublicUrl)
  const labels = url.hostname.split('.')
  // `localhost` and a bare domain get the label in front; `seo.<domaine>` has its first label swapped.
  url.hostname = labels.length >= 3 ? ['leads', ...labels.slice(1)].join('.') : `leads.${url.hostname}`
  return url.origin
}

/** On the operator's own link to an audit: opening it is not the prospect opening it. */
export const AUDIT_PREVIEW_PARAM = 'apercu'
export const auditPreviewUrl = (auditUrl: string): string => `${auditUrl}?${AUDIT_PREVIEW_PARAM}=1`

export interface ProspectLinks {
  audit: string
  /** The page that asks for a click (the link at the foot of the e-mail). */
  unsubscribePage: string
  /** Where a mail client posts the one-click unsubscribe (RFC 8058). */
  unsubscribeOneClick: string
  privacy: string
}

export function prospectLinks(origin: string, tokens: { token: string; unsubscribeToken: string }): ProspectLinks {
  if (!isLeadToken(tokens.token) || !isLeadToken(tokens.unsubscribeToken)) throw new Error('jeton de prospect invalide')
  return {
    audit: `${origin}/a/${tokens.token}`,
    unsubscribePage: `${origin}/desinscription/${tokens.unsubscribeToken}`,
    unsubscribeOneClick: `${origin}/api/leads/desinscription/${tokens.unsubscribeToken}`,
    privacy: `${origin}${LEADS_PRIVACY_PATH}`,
  }
}
