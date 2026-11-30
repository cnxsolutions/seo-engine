// ─────────────────────────────────────────────────────────────────────────────
// When OpenAI cannot answer AT ALL — no key, a refused key, no credit — and when
// it only failed this once (rate limit, timeout, overload). docs/cadrage.md L9.
//
// The difference decides what the background tasks do: an outage hands them to
// Claude (lib/ai/provider.ts, `standIn`); a passing failure is the caller's to
// retry, as before. Shared with the « Vérifier la clé » button of Paramètres, so
// the screen and the engine read OpenAI's answer the same way.
// ─────────────────────────────────────────────────────────────────────────────

export type OpenAiOutage = 'missing_key' | 'refused_key' | 'no_credit'

export const OUTAGE_TEXT: Readonly<Record<OpenAiOutage, string>> = {
  missing_key: 'clé absente',
  refused_key: 'clé refusée',
  no_credit: 'crédit épuisé',
}

/** Thrown by `getOpenAiClient` when no key is in force: an outage, not a bug. */
export class OpenAiKeyMissingError extends Error {
  constructor() {
    super('Clé OpenAI absente : à saisir dans Paramètres.')
    this.name = 'OpenAiKeyMissingError'
  }
}

/**
 * OpenAI says « no credit » in more than one way: `insufficient_quota` as the
 * type (and, on older accounts, as the code), `credit_balance_exhausted` as the
 * code — the answer seen on 30/11/2026 for an account at zero. Any of them.
 */
export function isOutOfCredit(error: { type?: string | null; code?: string | null } | null | undefined): boolean {
  return error?.type === 'insufficient_quota' || error?.code === 'insufficient_quota' || error?.code === 'credit_balance_exhausted'
}

/**
 * The outage behind an error thrown by an OpenAI call, or null for anything
 * else. The SDK's `APIError` carries `status` and the body's `type`/`code`, both
 * at its top level and under `error`.
 */
export function openAiOutage(error: unknown): OpenAiOutage | null {
  if (error instanceof OpenAiKeyMissingError) return 'missing_key'
  if (!error || typeof error !== 'object') return null
  const failure = error as { status?: number; type?: string | null; code?: string | null; error?: { type?: string | null; code?: string | null } }
  if (failure.status === 401) return 'refused_key'
  if (failure.status === 429 && (isOutOfCredit(failure) || isOutOfCredit(failure.error))) return 'no_credit'
  return null
}
