// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the opposition list (migration 031)
// docs/cadrage-leads.md RGPD-1, R1, R14 (P0)
// ─────────────────────────────────────────────────────────────────────────────
//
// Read before a company enters the list of prospects and again right before an
// e-mail leaves (R1); written by an unsubscribe, a complaint, a hard bounce or
// the operator. An address is kept as its FINGERPRINT only: the list proves
// that someone said no without keeping who they are in clear.
//
// A value that does not normalize (src/core/domain/leads/suppression.ts) is
// refused on the way in and matches nothing on the way out — never a silent
// "not suppressed" for an address that was merely written differently.

import { sha256Hex } from '@/lib/crypto'
import { createServiceClient } from '@/lib/supabase'
import {
  normalizeEmail,
  normalizeSiren,
  type SuppressionKind,
  type SuppressionReason,
} from '@/src/core/domain/leads/suppression'

export interface SuppressionTarget {
  email?: string | null
  siren?: string | null
}

interface StoredKey {
  kind: SuppressionKind
  value: string
}

/** The fingerprint the list stores for an address: SHA-256 of its normalized form. */
export async function emailFingerprint(email: string): Promise<string | null> {
  const normalized = normalizeEmail(email)
  return normalized ? sha256Hex(normalized) : null
}

async function keysOf(target: SuppressionTarget): Promise<StoredKey[]> {
  const keys: StoredKey[] = []
  const fingerprint = target.email ? await emailFingerprint(target.email) : null
  if (fingerprint) keys.push({ kind: 'email', value: fingerprint })
  const siren = target.siren ? normalizeSiren(target.siren) : null
  if (siren) keys.push({ kind: 'siren', value: siren })
  return keys
}

/** Whether the address or the company has asked never to be contacted again. */
export async function isSuppressed(target: SuppressionTarget): Promise<boolean> {
  const keys = await keysOf(target)
  if (keys.length === 0) return false

  // A fingerprint is 64 hex characters, a SIREN 9 digits: one `in` cannot mix them up.
  const { data, error } = await createServiceClient()
    .from('lead_suppressions')
    .select('kind,value')
    .in('value', keys.map((key) => key.value))
  if (error) throw new Error(`liste d'opposition illisible : ${error.message}`)

  return (data ?? []).some((row) => keys.some((key) => key.kind === row.kind && key.value === row.value))
}

/**
 * Records an opposition. Recording the same one twice keeps the first entry:
 * it is when the person asked. Throws on a value that is not an address or a
 * SIREN — an opposition that cannot be matched later would be worse than an error now.
 */
export async function suppress(kind: SuppressionKind, raw: string, reason: SuppressionReason): Promise<void> {
  const value = kind === 'email' ? await emailFingerprint(raw) : normalizeSiren(raw)
  if (!value) throw new Error(kind === 'email' ? 'adresse e-mail invalide' : 'SIREN invalide')

  const { error } = await createServiceClient()
    .from('lead_suppressions')
    .upsert({ kind, value, reason }, { onConflict: 'kind,value', ignoreDuplicates: true })
  // R14: the error is the database's, never the address.
  if (error) throw new Error(`opposition non enregistrée : ${error.message}`)
}

/** SIRENs per read: an `in` list of 9-digit values stays well inside a URL. */
const SIREN_LOOKUP_BATCH = 500

/**
 * The SIRENs of a whole day of creations that are on the list, in a few reads
 * rather than one per company (R1, at the entry of the collection). A value
 * that is not a valid SIREN is simply never found.
 */
export async function opposedSirens(sirens: readonly string[]): Promise<Set<string>> {
  const valid = [...new Set(sirens.map((siren) => normalizeSiren(siren)).filter((siren): siren is string => siren !== null))]
  const opposed = new Set<string>()
  const supabase = createServiceClient()
  for (let start = 0; start < valid.length; start += SIREN_LOOKUP_BATCH) {
    const { data, error } = await supabase
      .from('lead_suppressions')
      .select('value')
      .eq('kind', 'siren')
      .in('value', valid.slice(start, start + SIREN_LOOKUP_BATCH))
    if (error) throw new Error(`liste d'opposition illisible : ${error.message}`)
    for (const row of data ?? []) opposed.add(row.value)
  }
  return opposed
}

/** Fingerprints per read: 64 characters each, so fewer than SIRENs fit in a URL. */
const FINGERPRINT_LOOKUP_BATCH = 100

/**
 * The addresses of a batch that are on the list, found by their fingerprints
 * in a few reads (R1, before an address is kept for a prospect). An address
 * that does not normalize is never found.
 */
export async function opposedEmails(emails: readonly string[]): Promise<Set<string>> {
  const byFingerprint = new Map<string, string>()
  for (const email of new Set(emails)) {
    const fingerprint = await emailFingerprint(email)
    if (fingerprint) byFingerprint.set(fingerprint, email)
  }
  const fingerprints = [...byFingerprint.keys()]
  const opposed = new Set<string>()
  const supabase = createServiceClient()
  for (let start = 0; start < fingerprints.length; start += FINGERPRINT_LOOKUP_BATCH) {
    const { data, error } = await supabase
      .from('lead_suppressions')
      .select('value')
      .eq('kind', 'email')
      .in('value', fingerprints.slice(start, start + FINGERPRINT_LOOKUP_BATCH))
    if (error) throw new Error(`liste d'opposition illisible : ${error.message}`)
    for (const row of data ?? []) {
      const email = byFingerprint.get(row.value)
      if (email) opposed.add(email)
    }
  }
  return opposed
}
