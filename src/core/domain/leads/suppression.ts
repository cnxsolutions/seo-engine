// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what the opposition list compares
// docs/cadrage-leads.md RGPD-1, R1 (P0)
// ─────────────────────────────────────────────────────────────────────────────
//
// An opposition must match however the address or the SIREN was written the day
// it was recorded and the day it is checked: `Contact@Plomberie.fr ` and
// `contact@plomberie.fr` are one person, `732 829 320` and `732829320` one
// company. Everything that goes in or out of the list passes through here
// first; a value that cannot be normalized is not a value, and is refused.
//
// Pure: no database, no crypto. The fingerprint of an address is taken by
// lib/leads/suppressions.ts, from the normalized form this file returns.

export type SuppressionKind = 'email' | 'siren'

export type SuppressionReason = 'opposition' | 'plainte' | 'rebond' | 'manuel'

/** One local part, one `@`, a domain with a dot; no spaces. Enough to refuse what is not an address. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** The address as the list stores and compares it, or null when it is not an address. */
export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase()
  return EMAIL_SHAPE.test(email) ? email : null
}

/**
 * The SIREN as nine digits, or null when it is not a valid one. Spaces and
 * dots are how people write it; the Luhn key is how INSEE builds it — a typo
 * that changes one digit no longer passes.
 */
export function normalizeSiren(raw: string): string | null {
  const siren = raw.replace(/[\s.]/g, '')
  if (!/^\d{9}$/.test(siren)) return null
  return passesLuhn(siren) ? siren : null
}

function passesLuhn(digits: string): boolean {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    // From the right, every second digit is doubled.
    let digit = Number(digits[digits.length - 1 - i])
    if (i % 2 === 1) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
  }
  return sum % 10 === 0
}
