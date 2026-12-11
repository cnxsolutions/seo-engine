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
