// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what the « Prospection » screen shows (P1)
// ─────────────────────────────────────────────────────────────────────────────
//
// The switch and the key as Paramètres holds them, how many companies the
// collection has kept, and its latest days. Read here so that the page knows
// neither the tables nor the settings.

import { prospectionSettings } from '@/lib/settings/values'
import { INTAKE_EXCLUSIONS, type IntakeSummary } from '@/src/core/domain/leads/intake'
import { countCompanies } from './companies'
import { latestCollections, type CollectionRecord } from './collections'
import { EXCLUSION_LABELS } from './labels'

export type CollectionState = 'on' | 'off' | 'no_key'

export interface LeadsOverview {
  state: CollectionState
  keptTotal: number
  collections: CollectionRecord[]
}

export async function loadLeadsOverview(): Promise<LeadsOverview> {
  const [settings, keptTotal, collections] = await Promise.all([prospectionSettings(), countCompanies(), latestCollections()])
  const state: CollectionState = !settings.enabled ? 'off' : settings.sireneKey ? 'on' : 'no_key'
  return { state, keptTotal, collections }
}

/** « 412 entrepreneurs individuels · 38 SCI et sociétés civiles », in the order of the rules; null when none. */
export function excludedDetail(excluded: IntakeSummary['excluded']): string | null {
  const parts = INTAKE_EXCLUSIONS
    .filter((reason) => (excluded[reason] ?? 0) > 0)
    .map((reason) => `${excluded[reason]} ${EXCLUSION_LABELS[reason]}`)
  return parts.length > 0 ? parts.join(' · ') : null
}

export function excludedTotal(excluded: IntakeSummary['excluded']): number {
  return INTAKE_EXCLUSIONS.reduce((sum, reason) => sum + (excluded[reason] ?? 0), 0)
}
