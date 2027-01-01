// ─────────────────────────────────────────────────────────────────────────────
// The SerpApi account — is the key accepted, how many searches are left?
// SEO Engine - What « Vérifier » says in Paramètres.
// ─────────────────────────────────────────────────────────────────────────────
//
// A refused key and an exhausted quota call for two different fixes. The key
// itself never leaves this module, not even masked.

export interface SerpAccount {
  plan: string | null
  /** Searches left this month on the plan, extra credits included when reported. */
  searchesLeft: number | null
  searchesPerMonth: number | null
  usedThisMonth: number | null
  /** The day the plan's searches start again, `YYYY-MM-DD`. */
  renewsOn: string | null
}

export interface SerpAccountAnswer {
  /** Null when it could not be read. */
  account: SerpAccount | null
  /** Why it could not: a refused key reads here. */
  accountError: string | null
}

const ACCOUNT_ENDPOINT = 'https://serpapi.com/account.json'
const ACCOUNT_TIMEOUT_MS = 8000

export async function readAccount(key: string): Promise<SerpAccountAnswer> {
  try {
    const url = new URL(ACCOUNT_ENDPOINT)
    url.searchParams.set('api_key', key)
    const response = await fetch(url.toString(), { signal: AbortSignal.timeout(ACCOUNT_TIMEOUT_MS) })
    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null

    if (response.status === 401 || response.status === 403) return { account: null, accountError: 'Clé refusée par SerpApi (401/403).' }
    if (!response.ok || !data) return { account: null, accountError: `SerpApi a répondu HTTP ${response.status}.` }
    if (typeof data.error === 'string') return { account: null, accountError: `SerpApi : ${data.error}` }
    return { account: accountOf(data), accountError: null }
  } catch (error) {
    return { account: null, accountError: `SerpApi injoignable : ${error instanceof Error ? error.message : String(error)}` }
  }
}

/** Exported for tests: the account payload, read field by field. */
export function accountOf(data: Record<string, unknown>): SerpAccount {
  const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
  return {
    plan: typeof data.plan_name === 'string' ? data.plan_name : typeof data.plan_id === 'string' ? data.plan_id : null,
    searchesLeft: num(data.total_searches_left) ?? num(data.plan_searches_left),
    searchesPerMonth: num(data.searches_per_month),
    usedThisMonth: num(data.this_month_usage),
    renewsOn: typeof data.plan_renewal_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.plan_renewal_date) ? data.plan_renewal_date : null,
  }
}
