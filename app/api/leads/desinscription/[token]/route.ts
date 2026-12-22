import { NextResponse, type NextRequest } from 'next/server'
import { clientIp } from '@/lib/client-ip'
import { unsubscribe } from '@/lib/leads/audit-pages'
import { UNSUBSCRIBE_TEXT } from '@/lib/leads/audit-text'
import { PUBLIC_LEAD_PAGES } from '@/lib/leads/gate'
import { publicUrl } from '@/lib/public-origin'
import { createRateLimiter } from '@/lib/rate-limit'

const changes = createRateLimiter(PUBLIC_LEAD_PAGES)

/**
 * POST /api/leads/desinscription/[token] — public on the prospecting name
 * (lib/leads/gate.ts), for two callers:
 *  - the button of /desinscription/[token] (form field `choix`): back to the
 *    page, which says it is done (303);
 *  - a mail client's one-click unsubscribe (RFC 8058, the List-Unsubscribe-Post
 *    header of every prospecting e-mail): no `choix`, 200.
 * Never a GET that changes anything: link scanners open every link of an
 * e-mail. An unknown token is 404. Unsubscribing twice is unsubscribing once.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const verdict = changes.hit(`ip:${clientIp(req.headers)}`)
  if (!verdict.allowed) {
    return NextResponse.json({ error: UNSUBSCRIBE_TEXT.tooMany }, { status: 429, headers: { 'Retry-After': String(verdict.retryAfterSeconds) } })
  }

  const { token } = await params
  const form = await req.formData().catch(() => null)
  const state = await unsubscribe(token)
  if (!state) return NextResponse.json({ error: 'Lien inconnu' }, { status: 404 })

  if (typeof form?.get('choix') !== 'string') return NextResponse.json({ ok: true })
  return NextResponse.redirect(publicUrl(`/desinscription/${encodeURIComponent(token)}`, req), 303)
}
