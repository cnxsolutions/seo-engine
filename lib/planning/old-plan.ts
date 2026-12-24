// ─────────────────────────────────────────────────────────────────────────────
// A plan from before the subjects (M5b)
// SEO Engine - Pure: read by the plan route and by the « Stratégie » tab.
// ─────────────────────────────────────────────────────────────────────────────

import type { PlanItemBrief } from '@/lib/types'

/**
 * Does the plan hold a page nobody chose: neither a validated subject nor a
 * client request behind it? Such a draft no longer starts, and the screen folds
 * such a plan away. A page set aside when the plan was written counts for nothing.
 */
export function plansUnchosenPage(items: readonly PlanItemBrief[]): boolean {
  return items.some((item) => (item.action?.kind ?? 'create') === 'create' && !item.subject_id && !item.client_request_id)
}
