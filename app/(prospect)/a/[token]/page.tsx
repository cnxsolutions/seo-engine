import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AuditView } from '@/components/leads/AuditView'
import { publicAudit } from '@/lib/leads/audit-pages'
import { LEADS_PRIVACY_PATH } from '@/lib/leads/gate'

export const metadata: Metadata = { title: { absolute: 'L’audit de votre site · CNX Solutions' } }
export const dynamic = 'force-dynamic'

/**
 * /a/[token] — the mini-audit of a prospect's site (AUD-3). Public on the
 * prospecting name only (lib/leads/gate.ts), opened from the e-mail: the token
 * is the only key, an unknown one is a 404. The report is the one frozen the
 * night it was built (lib/leads/audits.ts), never a crawl at this click.
 */
export default async function AuditPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const audit = await publicAudit(token)
  if (!audit) notFound()

  return (
    <AuditView
      companyName={audit.companyName}
      town={audit.town}
      domain={audit.domain}
      report={audit.report}
      privacyHref={LEADS_PRIVACY_PATH}
      unsubscribeHref={`/desinscription/${encodeURIComponent(audit.unsubscribeToken)}`}
    />
  )
}
