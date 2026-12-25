import { NextRequest, NextResponse, after } from 'next/server'
import { publicUrl } from '@/lib/public-origin'
import { exchangeCode, getGoogleUserEmail } from '@/lib/google/auth'
import { upsertGoogleConnection } from '@/lib/google/client'
import { triggerGscSyncOnConnect } from '@/lib/google/sync'

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code')
  const siteId = req.nextUrl.searchParams.get('state')
  const error = req.nextUrl.searchParams.get('error')

  if (!siteId) return NextResponse.redirect(publicUrl('/dashboard', req))
  // The settings of the site are where the connection was asked for: they say why it was not made.
  const refused = (reason: string) =>
    NextResponse.redirect(publicUrl(`/sites/${encodeURIComponent(siteId)}/reglages?error=${encodeURIComponent(reason)}`, req))

  if (error) return refused(error === 'access_denied' ? 'L’accès n’a pas été accordé sur la page de Google.' : `Google a refusé la connexion (${error}).`)
  if (!code) return refused('Google n’a pas renvoyé de réponse complète. Recommencez.')

  try {
    const tokens = await exchangeCode(code)
    const email = await getGoogleUserEmail(tokens.access_token)
    const expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString()

    await upsertGoogleConnection(siteId, {
      google_email: email,
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      token_expires_at: expiresAt,
      scopes: tokens.scope.split(' '),
    })

    // A reconnection already knows which property to read, so the data can start
    // arriving before the operator has clicked anything. A first connection has
    // no property yet and the sync reports `skipped` — the selection step fires
    // it again.
    //
    // `after()` runs this once the redirect has been sent: the sync can neither
    // delay it nor break it, and — unlike a floating promise — it is awaited by
    // the runtime, so its logs are never truncated by the request ending.
    after(async () => {
      await triggerGscSyncOnConnect(siteId, 'oauth_callback')
    })

    return NextResponse.redirect(publicUrl(`/sites/${siteId}/google/select`, req))
  } catch (err) {
    return refused(err instanceof Error ? err.message : 'La connexion n’a pas abouti.')
  }
}
