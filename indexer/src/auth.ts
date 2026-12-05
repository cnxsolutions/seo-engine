// ─────────────────────────────────────────────────────────────────────────────
// The indexer's only lock: a shared token, compared in constant time
// ─────────────────────────────────────────────────────────────────────────────

import { createHash, timingSafeEqual } from 'node:crypto'

/** `openssl rand -hex 32` gives 64; under 32 the indexer refuses every request. */
export const MIN_TOKEN_LENGTH = 32

export function isUsableToken(token: string): boolean {
  return token.length >= MIN_TOKEN_LENGTH
}

/**
 * Does `Authorization: Bearer <token>` carry the expected token? Both sides are
 * hashed first: timingSafeEqual needs equal lengths, and a length check would
 * itself leak the token's length.
 */
export function bearerMatches(header: string | undefined, expected: string): boolean {
  if (!isUsableToken(expected) || !header?.startsWith('Bearer ')) return false
  const given = createHash('sha256').update(header.slice('Bearer '.length)).digest()
  return timingSafeEqual(given, createHash('sha256').update(expected).digest())
}
