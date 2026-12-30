// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what the « Prospection » screen shows (P1 to P5)
// ─────────────────────────────────────────────────────────────────────────────
//
// The switch and the key as Paramètres holds them, how many companies the
// collection has kept, the domains found for them, what the night's reading
// made of their sites, and the latest days of both sources. Read here so that
// the page knows neither the tables nor the settings.

import { prospectionSettings } from '@/lib/settings/values'
import { countCompanies } from './companies'
import { COLLECTION_EXCLUSIONS, latestCollections, type CollectionExclusions, type CollectionRecord } from './collections'
import { domainFigures, type DomainFigures } from './domains'
import { EXCLUSION_LABELS } from './labels'
import { messageCounts, type MessageCounts } from './messages'
import { prospectFigures, type ProspectFigures } from './prospects'

export type CollectionState = 'on' | 'off' | 'no_key'

export interface LeadsOverview {
  state: CollectionState
  keptTotal: number
  /** The last day read in Sirene, null before the first one. */
  lastCompaniesDay: string | null
  domains: DomainFigures
  prospects: ProspectFigures
  collections: CollectionRecord[]
  /** The e-mails to validate, waiting for an audit, waiting to leave, sent (P5). */
  messages: MessageCounts
}

export async function loadLeadsOverview(): Promise<LeadsOverview> {
  const [settings, keptTotal, domains, prospects, collections, messages] = await Promise.all([
    prospectionSettings(),
    countCompanies(),
    domainFigures(),
    prospectFigures(),
    latestCollections(),
    messageCounts(),
  ])
  const state: CollectionState = !settings.enabled ? 'off' : settings.sireneKey ? 'on' : 'no_key'
  const lastCompaniesDay = collections.find((collection) => collection.source === 'sirene')?.day ?? null
  return { state, keptTotal, lastCompaniesDay, domains, prospects, collections, messages }
}

/** « 412 entrepreneurs individuels · 38 SCI et sociétés civiles », in the order of the rules; null when none. */
export function excludedDetail(excluded: CollectionExclusions): string | null {
  const parts = COLLECTION_EXCLUSIONS
    .filter((reason) => (excluded[reason] ?? 0) > 0)
    .map((reason) => `${excluded[reason]} ${EXCLUSION_LABELS[reason]}`)
  return parts.length > 0 ? parts.join(' · ') : null
}

export function excludedTotal(excluded: CollectionExclusions): number {
  return COLLECTION_EXCLUSIONS.reduce((sum, reason) => sum + (excluded[reason] ?? 0), 0)
}
