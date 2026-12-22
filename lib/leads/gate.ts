// ─────────────────────────────────────────────────────────────────────────────
// The prospecting module's branch of proxy.ts
// docs/cadrage-leads.md § 4.1, § 4.5 (P0)
// ─────────────────────────────────────────────────────────────────────────────
//
// leads.cnx-solutions.fr reaches the SAME container as the engine: nginx sends
// both names to one port, and only the Host header tells them apart. On that
// name:
//
//   - `/` is the prospecting back-office (`/leads`), behind the operator's gate
//     like everything else;
//   - three shapes of path open WITHOUT the secret, because a prospect reaches
//     them from an e-mail: the audit of their site (`/a/<token>`), the
//     unsubscribe page (`/desinscription/<token>`) and the one-click
//     unsubscribe it posts to (`/api/leads/desinscription/<token>`, RFC 8058).
//
// Exactly one token segment, from a closed alphabet: `/a`, `/a/x/y` or
// `/ab/<token>` stay behind the gate. On the engine's own name these paths are
// not public at all — a link of a prospecting e-mail always carries the leads
// name, so nothing else needs the exception.
//
// Each of these pages answers 404 for a token it does not know: the token is
// what opens them, the path alone opens nothing.
//
// One more page opens on that name, without a token: the prospects' privacy
// policy (`/confidentialite`, P4), which the first e-mail links to (R8).
//
// Every public page of that name goes out with strict headers (§ 4.5): a CSP
// that runs no script but the framework's own, carried by a nonce drawn per
// request; no framing, no sniffing, no referrer (the token is in the URL), no
// indexing. The proxy also counts them per IP.

/** The first label of the name the module is served on: leads.<domaine>, leads.localhost in dev. */
const LEADS_LABEL = 'leads'

/**
 * A token is url-safe base64 or a uuid: at least 22 characters, which is what
 * 128 random bits take in base64url (the floor set by the cadrage, § 4.5).
 */
const PUBLIC_LEAD_PATH = /^\/(?:a|desinscription|api\/leads\/desinscription)\/[A-Za-z0-9_-]{22,64}\/?$/

/** Whether the request came in on the prospecting name. `Host` is set by nginx (deploy/bootstrap.sh). */
export function isLeadsHost(host: string | null): boolean {
  if (!host) return false
  const name = host.toLowerCase().replace(/:\d+$/, '')
  return name.split('.')[0] === LEADS_LABEL && name.includes('.')
}

export function isPublicLeadPath(pathname: string): boolean {
  return PUBLIC_LEAD_PATH.test(pathname)
}

/** Where `/` of the prospecting name leads, once the operator is through the gate. */
export const LEADS_HOME = '/leads'

/** The prospects' privacy policy: public on the prospecting name, no token. */
export const LEADS_PRIVACY_PATH = '/confidentialite'

export function isLeadsPrivacyPath(pathname: string): boolean {
  return pathname === LEADS_PRIVACY_PATH || pathname === `${LEADS_PRIVACY_PATH}/`
}

/**
 * Where Brevo reports a bounce or a complaint (P5, MAIL-6). Open without the
 * operator's secret, on the prospecting name only: the route asks for its own
 * (Paramètres > Envoi de la prospection), and refuses everything without it.
 */
export const LEADS_WEBHOOK_PATH = '/api/leads/brevo'

export function isLeadsWebhookPath(pathname: string): boolean {
  return pathname === LEADS_WEBHOOK_PATH
}

/** Brevo's calls per IP and per minute: one per event, a few dozen sends a day. */
export const LEADS_WEBHOOK_CALLS = { limit: 120, windowMs: 60_000 } as const

/** Public pages per IP and per minute: a prospect opens one or two, a scanner of tokens many. */
export const PUBLIC_LEAD_PAGES = { limit: 30, windowMs: 60_000 } as const

/**
 * The Content-Security-Policy of a public page. Next reads the nonce from the
 * request's copy of this header and puts it on its own scripts; nothing else
 * runs. `development` adds what React's dev build needs (eval), never shipped.
 */
export function publicPageCsp(nonce: string, development = false): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

/** The other headers of a public page, besides its CSP. */
export const PUBLIC_PAGE_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
}
