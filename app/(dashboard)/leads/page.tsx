// ─────────────────────────────────────────────────────────────────────────────
// Prospection — the back-office of the prospecting module
// docs/cadrage-leads.md § 4.5 (P0: the empty screen; the queue arrives with P5)
// ─────────────────────────────────────────────────────────────────────────────
//
// `/` of leads.<domaine> lands here (proxy.ts, lib/leads/gate.ts), behind the
// operator's gate like every other screen of the console.

import { Radar } from 'lucide-react'
import { EmptyState, PageHeader } from '@/components/ui'
import { LEADS_TEXT } from '@/lib/leads/labels'

export default function LeadsPage() {
  return (
    <div>
      <PageHeader icon={Radar} badge={LEADS_TEXT.eyebrow} title={LEADS_TEXT.title} subtitle={LEADS_TEXT.subtitle} />
      <EmptyState icon={Radar} title={LEADS_TEXT.emptyTitle} description={LEADS_TEXT.emptyBody} />
    </div>
  )
}
