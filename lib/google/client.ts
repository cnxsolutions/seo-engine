import { refreshAccessToken } from './auth'
import { createServiceClient } from '@/lib/supabase'

export interface GoogleConnection {
  id: string
  site_id: string
  google_email: string
  access_token: string
  refresh_token: string
  token_expires_at: string
  scopes: string[]
  gsc_site_url: string | null
  created_at: string
  updated_at: string
}

export async function getGoogleConnection(siteId: string): Promise<GoogleConnection | null> {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from('google_connections')
    .select('*')
    .eq('site_id', siteId)
    .maybeSingle()

  if (error) throw new Error(error.message)
  return data as GoogleConnection | null
}

/**
 * One connection per site, keyed on site_id.
 *
 * Without `onConflict`, PostgREST infers the conflict target from the PRIMARY
 * KEY. Every caller here writes a partial row without `id` — a token refresh
 * carries only `access_token` and `token_expires_at` — so the statement was an
 * INSERT of a brand new row: a second connection for the same site if nothing
 * constrained site_id, an outright error if something did. Either way the site
 * lost its Google access on the first token refresh, which is at most one hour
 * after connecting.
 *
 * Requires the unique index created by migration 010.
 */
/**
 * Create or replace a site's Google connection.
 *
 * For the OAuth callback, which holds a COMPLETE connection. Do not use it to
 * write a subset of the columns: PostgREST's upsert is `INSERT … ON CONFLICT DO
 * UPDATE`, and PostgreSQL validates the insert tuple BEFORE it detects the
 * conflict — so a partial payload fails on `google_email NOT NULL` even when the
 * row already exists and would only have been updated. Use
 * `updateGoogleConnection` for that.
 */
export async function upsertGoogleConnection(siteId: string, values: Partial<GoogleConnection>) {
  const supabase = createServiceClient()
  const { error } = await supabase
    .from('google_connections')
    .upsert({ site_id: siteId, ...values }, { onConflict: 'site_id' })

  if (error) throw new Error(error.message)
}

/** Patch an EXISTING connection — the token refresh path. Never inserts. */
export async function updateGoogleConnection(siteId: string, values: Partial<GoogleConnection>) {
  const supabase = createServiceClient()
  const { error } = await supabase
    .from('google_connections')
    .update(values)
    .eq('site_id', siteId)

  if (error) throw new Error(error.message)
}

export async function deleteGoogleConnection(siteId: string) {
  const supabase = createServiceClient()
  const { error } = await supabase
    .from('google_connections')
    .delete()
    .eq('site_id', siteId)

  if (error) throw new Error(error.message)
}

export type GoogleFetch = (url: string, options?: RequestInit) => Promise<Response>

/**
 * How much life a token must have left before a READ is issued.
 *
 * Five minutes is enough for a read because a read that dies on an expired token
 * is a read that gets repeated. Nothing was created, nothing is in doubt.
 */
export const TOKEN_MARGIN_READ_MS = 5 * 60 * 1000

/**
 * A fetch already carrying this site's Google credentials.
 *
 * @param opts.minRemainingMs how much validity the access token must still have
 *   for it to be reused. A long run asks for more than `TOKEN_MARGIN_READ_MS`:
 *   the token is never looked at again once the client is handed out.
 */
export async function getAuthenticatedClient(
  siteId: string,
  opts?: { minRemainingMs?: number }
): Promise<{ fetch: GoogleFetch; connection: GoogleConnection }> {
  const connection = await getGoogleConnection(siteId)
  if (!connection) throw new Error('Aucune connexion Google pour ce site')

  let accessToken = connection.access_token
  const expiresAt = new Date(connection.token_expires_at).getTime()

  // An unreadable expiry counts as expired. `new Date('…').getTime()` is NaN, and
  // every comparison against NaN is false — so the stored date going bad used to
  // mean "never refresh" and handed out a token nobody could vouch for.
  // Negative infinity rather than 0, so that even a caller asking for a margin of
  // 0 refreshes: "use it until it dies" needs a death date to be honoured.
  const remainingMs = Number.isNaN(expiresAt) ? Number.NEGATIVE_INFINITY : expiresAt - Date.now()

  // Refresh when less than the requested margin is left. `??` and not `||`: a
  // caller asking for 0 is asking for "use the token until it dies", and `||`
  // would silently hand it the five-minute default instead.
  const minRemainingMs = opts?.minRemainingMs ?? TOKEN_MARGIN_READ_MS
  if (remainingMs < minRemainingMs) {
    const refreshed = await refreshAccessToken(connection.refresh_token)
    accessToken = refreshed.access_token

    const newExpiresAt = new Date(Date.now() + refreshed.expires_in * 1000).toISOString()
    // UPDATE, not upsert: the connection was loaded above, so it exists, and an
    // upsert of these two columns alone violates google_email NOT NULL.
    await updateGoogleConnection(siteId, {
      access_token: accessToken,
      token_expires_at: newExpiresAt,
    })
    connection.access_token = accessToken
    connection.token_expires_at = newExpiresAt
  }

  const googleFetch: GoogleFetch = (url, options = {}) => {
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...options.headers,
    }
    return fetch(url, { ...options, headers })
  }

  return { fetch: googleFetch, connection }
}

export async function listConnectedSiteIds(): Promise<string[]> {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from('google_connections')
    .select('site_id')

  if (error) return []
  return (data || []).map((row) => row.site_id)
}
