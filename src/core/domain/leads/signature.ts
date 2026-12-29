// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — who signs an e-mail, and the number a prospect may call
// docs/cadrage-leads.md § P9 (P9c)
// ─────────────────────────────────────────────────────────────────────────────
//
// Typed in Paramètres > Envoi de la prospection. Without both, no e-mail is
// rendered: a message nobody signs is what the owner refused.
//
// Pure: no network, no database.

import type { SettingValues } from '../settings/groups'

export interface Signature {
  name: string
  /** As it is read: « 01 23 45 67 89 ». */
  phone: string
  /** As a telephone dials it: +33123456789. */
  dial: string
}

/** The nine digits of a French number, however it was typed; null when it is not one. */
export function frenchPhone(typed: string): string | null {
  return /^(?:\+33|0033|0)([1-9]\d{8})$/.exec(typed.replace(/[\s.()-]/g, ''))?.[1] ?? null
}

export function readSignature({ signatureName, signaturePhone }: SettingValues): Signature | null {
  const name = String(signatureName ?? '').replace(/\s+/g, ' ').trim()
  const digits = frenchPhone(String(signaturePhone ?? ''))
  if (!name || !digits) return null
  return { name, phone: `0${digits}`.replace(/\d{2}(?=\d)/g, '$& '), dial: `+33${digits}` }
}
