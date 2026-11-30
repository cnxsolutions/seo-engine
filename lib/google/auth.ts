import { googleOAuthClient } from '@/lib/settings/values'

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'

// `webmasters` instead of `webmasters.readonly`: it includes every read the
// readonly scope allows AND the sitemap submission in lib/google/gsc.ts, which
// is what replaces the sitemap ping Google removed in 2023. Sites connected
// before this change keep working for reads; submitting a sitemap on one of
// them returns 403 until it is reconnected.
const SCOPES = [
  'https://www.googleapis.com/auth/business.manage',
  'https://www.googleapis.com/auth/webmasters',
  'https://www.googleapis.com/auth/userinfo.email',
]

/**
 * Where Google sends the operator back. It belongs to this deployment (it must
 * be declared in the Google Cloud client), so it stays on the server and is only
 * shown in « Paramètres », to be copied.
 */
export function googleRedirectUri(env: Readonly<Record<string, string | undefined>> = process.env): string {
  return env.GOOGLE_REDIRECT_URI?.trim() || 'http://localhost:3000/api/google/callback'
}

/** The OAuth client in force: « Paramètres », else the server's GOOGLE_CLIENT_*. */
async function getCredentials() {
  const client = await googleOAuthClient()
  if (!client) throw new Error('Identifiants de connexion Google absents : à saisir dans Paramètres.')
  return { ...client, redirectUri: googleRedirectUri() }
}

export async function generateAuthUrl(siteId: string): Promise<string> {
  const { clientId, redirectUri } = await getCredentials()

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    state: siteId,
  })

  return `${GOOGLE_AUTH_URL}?${params.toString()}`
}

export interface TokenResponse {
  access_token: string
  refresh_token: string
  expires_in: number
  token_type: string
  scope: string
}

export async function exchangeCode(code: string): Promise<TokenResponse> {
  const { clientId, clientSecret, redirectUri } = await getCredentials()

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(`Google token exchange failed: ${(err as { error_description?: string }).error_description || res.status}`)
  }

  return res.json()
}

export async function refreshAccessToken(refreshToken: string): Promise<{ access_token: string; expires_in: number }> {
  const { clientId, clientSecret } = await getCredentials()

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
    }),
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(`Google token refresh failed: ${(err as { error_description?: string }).error_description || res.status}`)
  }

  return res.json()
}

export async function getGoogleUserEmail(accessToken: string): Promise<string> {
  const res = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  })

  if (!res.ok) return 'unknown'
  const data = await res.json()
  return (data as { email?: string }).email || 'unknown'
}
