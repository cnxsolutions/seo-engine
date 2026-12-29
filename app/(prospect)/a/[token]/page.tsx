import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AuditView } from '@/components/leads/AuditView'
import { publicAudit } from '@/lib/leads/audit-pages'
import { LEADS_PRIVACY_PATH } from '@/lib/leads/gate'
import { AUDIT_PREVIEW_PARAM } from '@/lib/leads/links'

export const metadata: Metadata = { title: { absolute: 'Votre site vu par Google · CNX Solutions' } }
export const dynamic = 'force-dynamic'

/**
 * /a/[token] — the mini-audit of a prospect's site (AUD-3). Public on the
 * prospecting name only (lib/leads/gate.ts), opened from the e-mail: the token
 * is the only key, an unknown one is a 404. The report is the one frozen the
 * night it was built (lib/leads/audits.ts), never a crawl at this click. The
 * operator's link says so (`?apercu=1`): it does not count as an opening.
 */
export default async function AuditPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, unknown>> }) {
  const [{ token }, query] = await Promise.all([params, searchParams])
  const audit = await publicAudit(token, { dated: query[AUDIT_PREVIEW_PARAM] === undefined })
  if (!audit) notFound()

  return (
    <AuditView
      domain={audit.domain}
      report={audit.report}
      privacyHref={LEADS_PRIVACY_PATH}
      unsubscribeHref={`/desinscription/${encodeURIComponent(audit.unsubscribeToken)}`}
    />
  )
}
