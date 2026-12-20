// ─────────────────────────────────────────────────────────────────────────────
// Access gate
// SEO Engine - One shared secret in front of every page and every API route.
//              Single operator, single instance: no accounts, no sessions table,
//              no identity provider — just "prove you are the operator".
//
//              The one exception is the CLIENT SPACE (`/espace`, `/api/espace`,
//              `/auth`): clients sign in with a code by e-mail and carry a
//              Supabase session, checked by lib/client-space/gate.ts. They never
//              see the Basic challenge, and the operator gate never opens for
//              a client session.
//
//              The other exception is the PROSPECTING name (leads.<domaine>,
//              docs/cadrage-leads.md § 4.1): the same container, where `/` is
//              the prospecting back-office, and where the three token pages a
//              prospect reaches from an e-mail open without the secret
//              (lib/leads/gate.ts). Everything else on that name is behind
//              this gate, exactly as on the engine's name.
//
//              This is the `proxy` file convention. Next 16 deprecated
//              `middleware.ts` (the build warns about it) and runs `proxy.ts` on
//              the NODE.JS runtime rather than the Edge one — `export const
//              config` keeps working for the matcher, but a route segment
//              `runtime` may not be declared here. lib/crypto stays on Web
//              Crypto regardless: it is global in Node 18+, and keeping it free
//              of `node:crypto` costs nothing.
// ─────────────────────────────────────────────────────────────────────────────

import { NextResponse, type NextRequest } from 'next/server'
import { timingSafeEqual } from '@/lib/crypto'
import { clientSpaceGate, isClientSpacePath } from '@/lib/client-space/gate'
import { clientIp } from '@/lib/client-ip'
import {
  isLeadsHost,
  isLeadsPrivacyPath,
  isLeadsWebhookPath,
  isPublicLeadPath,
  LEADS_HOME,
  LEADS_WEBHOOK_CALLS,
  PUBLIC_LEAD_PAGES,
  PUBLIC_PAGE_HEADERS,
  publicPageCsp,
} from '@/lib/leads/gate'
import { createRateLimiter } from '@/lib/rate-limit'

/**
 * Shown by the browser's native credential prompt. There is no login page: the
 * dashboard is a handful of server components under app/(dashboard), and a
 * Basic challenge authenticates the pages, the fetch() calls they make and
 * `curl` alike, without a single line of UI.
 */
const REALM = 'seo-engine'

/**
 * A secret shorter than this, on a public IP, is a matter of hours. The gate
 * refuses to run with one rather than pretending to protect anything.
 */
const MIN_SECRET_LENGTH = 16

/** The prospects' pages, counted per IP: a token is long, but a scanner is patient. */
const publicLeadPages = createRateLimiter(PUBLIC_LEAD_PAGES)
/** Brevo's reports, counted apart: a burst of bounces must not lock the prospects' pages, nor the reverse. */
const leadsWebhookCalls = createRateLimiter(LEADS_WEBHOOK_CALLS)

export async function proxy(req: NextRequest) {
  const expected = process.env.APP_ACCESS_SECRET

  // Fail closed, deliberately.
  //
  // The tempting alternative — "no secret configured, let everything through" —
  // means one forgotten variable in the VPS environment silently republishes the
  // whole instance to the internet: every API route, the campaign runner that
  // spends money on Anthropic and OpenAI, and the sites list. A gate that opens
  // when its configuration is missing is not a gate.
  if (!expected || expected.length < MIN_SECRET_LENGTH) {
    return NextResponse.json(
      { error: `Instance verrouillee: APP_ACCESS_SECRET absente ou trop courte (${MIN_SECRET_LENGTH} caracteres minimum).` },
      { status: 503 }
    )
  }

  // A session cookie is as ambient as Basic credentials: cross-site writes are
  // refused on both doors, before either looks at who is asking.
  if (isCrossSiteWrite(req)) return crossSiteRefusal()

  const { pathname } = req.nextUrl
  const onLeadsHost = isLeadsHost(req.headers.get('host'))

  // A prospect's page: the token decides, and its answer is the prospect's alone.
  if (onLeadsHost && (isPublicLeadPath(pathname) || isLeadsPrivacyPath(pathname))) return publicLeadPage(req)
  // Brevo's reports: the route checks Brevo's own secret.
  if (onLeadsHost && isLeadsWebhookPath(pathname)) return leadsWebhook(req)

  if (isClientSpacePath(pathname)) return clientSpaceGate(req)

  const presented = readPresentedSecret(req)
  if (presented === null) return challenge()

  if (!(await timingSafeEqual(presented, expected))) return challenge()

  if (onLeadsHost && pathname === '/') return NextResponse.rewrite(new URL(LEADS_HOME, req.url))

  return NextResponse.next()
}

/**
 * A public page of the prospecting name (lib/leads/gate.ts): counted per IP,
 * then let through with its CSP — the request carries it too, which is where
 * Next reads the nonce it puts on its scripts.
 */
function publicLeadPage(req: NextRequest) {
  const verdict = publicLeadPages.hit(`ip:${clientIp(req.headers)}`)
  if (!verdict.allowed) {
    return NextResponse.json(
      { error: 'Trop de demandes, reessayez dans une minute.' },
      { status: 429, headers: { 'Retry-After': String(verdict.retryAfterSeconds), 'Cache-Control': 'no-store' } },
    )
  }

  const nonce = btoa(crypto.randomUUID())
  const csp = publicPageCsp(nonce, process.env.NODE_ENV === 'development')
  const requestHeaders = new Headers(req.headers)
  requestHeaders.set('content-security-policy', csp)
  const response = NextResponse.next({ request: { headers: requestHeaders } })
  response.headers.set('Content-Security-Policy', csp)
  for (const [name, value] of Object.entries(PUBLIC_PAGE_HEADERS)) response.headers.set(name, value)
  return response
}

function leadsWebhook(req: NextRequest) {
  const verdict = leadsWebhookCalls.hit(`ip:${clientIp(req.headers)}`)
  if (!verdict.allowed) {
    return NextResponse.json(
      { error: 'Trop de demandes, reessayez dans une minute.' },
      { status: 429, headers: { 'Retry-After': String(verdict.retryAfterSeconds), 'Cache-Control': 'no-store' } },
    )
  }
  return NextResponse.next()
}

function crossSiteRefusal() {
  return NextResponse.json({ error: 'Requete cross-site refusee' }, { status: 403 })
}

/** Requests that change nothing, and so need no cross-site protection. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Whether a third-party page triggered this write.
 *
 * Basic credentials are *ambient*: once the browser has them it replays them on
 * every request to this origin, including a form POST that some other site
 * submits on the operator's behalf. Authentication alone would therefore leave
 * `POST /api/campaigns/[id]/run` — which ignores its body and bills Anthropic —
 * one hidden form away from anyone who gets the operator to open a page.
 *
 * `Sec-Fetch-Site` is set by the browser itself and cannot be forged from a
 * page. Its absence means a non-browser client (curl, the plugin, a script),
 * which is not a confused deputy and is let through. Deliberately no fallback on
 * `Origin` vs the request host: behind a reverse proxy the two disagree often
 * enough to reject the operator's own dashboard.
 */
function isCrossSiteWrite(req: NextRequest): boolean {
  if (SAFE_METHODS.has(req.method)) return false

  const fetchSite = req.headers.get('sec-fetch-site')
  return fetchSite !== null && fetchSite !== 'same-origin' && fetchSite !== 'none'
}

/**
 * The secret as the caller sent it, or null when the request carries none.
 *
 * Three shapes, one secret. `X-App-Secret` is for scripts and `curl`, `Bearer`
 * for anything that already speaks OAuth-ish headers, and `Basic` exists purely
 * so that a browser handed a 401 prompts for the secret by itself — the username
 * half is ignored on purpose, there is only one operator to authenticate.
 */
function readPresentedSecret(req: NextRequest): string | null {
  const headerSecret = req.headers.get('x-app-secret')
  if (headerSecret) return headerSecret

  const authorization = req.headers.get('authorization')
  if (!authorization) return null

  const [scheme, value] = splitOnce(authorization, ' ')
  if (!value) return null

  if (scheme.toLowerCase() === 'bearer') return value

  if (scheme.toLowerCase() === 'basic') {
    const decoded = decodeBase64(value)
    if (decoded === null) return null
    const [, password] = splitOnce(decoded, ':')
    return password || null
  }

  return null
}

/**
 * 401 with the Basic challenge attached, used both for "no credentials" and for
 * "wrong credentials": telling those two apart only helps whoever is guessing.
 */
function challenge() {
  return NextResponse.json(
    { error: 'Unauthorized' },
    {
      status: 401,
      headers: {
        'WWW-Authenticate': `Basic realm="${REALM}", charset="UTF-8"`,
        // Nothing behind this gate may sit in a shared cache.
        'Cache-Control': 'no-store',
      },
    }
  )
}

/** `atob` yields a binary string; the round-trip through bytes keeps UTF-8 secrets intact. */
function decodeBase64(value: string): string | null {
  try {
    const binary = atob(value)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    return new TextDecoder().decode(bytes)
  } catch {
    return null
  }
}

function splitOnce(value: string, separator: string): [string, string] {
  const index = value.indexOf(separator)
  if (index === -1) return [value, '']
  return [value.slice(0, index), value.slice(index + separator.length)]
}

export const config = {
  matcher: [
    /*
     * Everything, minus a short list:
     *
     * - api/webhook/wordpress : called by the client WordPress sites, which have
     *   no business holding the operator's secret. It authenticates its callers
     *   itself, per site — see app/api/webhook/wordpress/route.ts.
     * - _next/static, _next/image, _next/webpack-hmr : build output and the dev
     *   hot-reload channel. Gating them buys nothing (no secret is served from
     *   there) and breaks `next dev`.
     * - favicon.ico, icon.svg : the tab icon. Every page links it, the client
     *   space and the prospects' pages included: gated, the browser answers its
     *   Basic challenge by asking a client for a username and a password.
     *
     * Note what is NOT excluded: /_next/data and every /api/* route other than
     * the webhook. The dashboard pages are server components, so their payloads
     * travel through the matched paths and stay behind the gate.
     *
     * Each exclusion ends in `(?:/|$)` so it matches a path SEGMENT and not a
     * prefix: a bare `api/webhook/wordpress` would also let a future
     * `/api/webhook/wordpress-admin` through the gate, unauthenticated, purely
     * because its name starts the same way.
     */
    '/((?!api/webhook/wordpress(?:/|$)|_next/static/|_next/image(?:/|$)|_next/webpack-hmr(?:/|$)|favicon\\.ico$|icon\\.svg$).*)',
  ],
}
