// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what each prospect sells, read on its site (P9f, F1)
// docs/cadrage-leads.md § P9f
// ─────────────────────────────────────────────────────────────────────────────
//
// Each morning, every prospect found in the night is sorted: a business of a town
// goes to the queue for Google Maps, an online shop to the search on Google
// (shops.ts), the others have nothing to look for. Until then a site was read just
// before its search on Maps, ten a day: a shop's contact window closed before its
// turn came.
//
// No browser here, and nothing written to a prospect. A log holds figures, never
// a name (R14).

import { prospectionSettings, type ProspectionSettings } from '@/lib/settings/values'
import { readSiteWords, type SiteWords } from '@/src/adapters/leads/site-reader'
import { parisDay } from '@/src/core/domain/leads/collection-days'
import { sortShop } from '@/src/core/domain/leads/shop'
import { checkBusiness, type ReadBusiness } from '@/src/core/domain/leads/standing'
import { readBusiness } from './business'
import { inPool } from './pool'
import { leadsToRead, saveStanding, type NewStanding, type QueuedLead } from './standing-store'

/** Three times what a night finds: the whole queue, unless something went wrong for days. */
export const READ_PER_RUN = 300
const READ_CONCURRENCY = 4

export interface ReadingCounts {
  read: number
  /** Businesses of a town, to look for on Maps. */
  local: number
  shops: number
}

export type ReadingOutcome =
  | { status: 'off' }
  | ({ status: 'done' } & ReadingCounts)
  | ({ status: 'failed'; message: string } & ReadingCounts)

export interface ReadingDeps {
  settings(): Promise<ProspectionSettings>
  leadsToRead(today: string, limit: number): Promise<QueuedLead[]>
  readSiteWords(siteUrl: string): Promise<SiteWords | null>
  readBusiness(siteText: string): Promise<ReadBusiness | null>
  saveStanding(lead: QueuedLead, standing: NewStanding, today: string): Promise<void>
  now(): Date
}

const defaultDeps = (): ReadingDeps => ({
  settings: prospectionSettings,
  leadsToRead,
  readSiteWords: (siteUrl) => readSiteWords(siteUrl),
  readBusiness,
  saveStanding,
  now: () => new Date(),
})

export async function sortProspects(deps: ReadingDeps = defaultDeps()): Promise<ReadingOutcome> {
  const settings = await deps.settings()
  if (!settings.enabled || !settings.sireneKey) return { status: 'off' }

  const counts: ReadingCounts = { read: 0, local: 0, shops: 0 }
  let failure: string | null = null
  try {
    const today = parisDay(deps.now())
    await inPool(await deps.leadsToRead(today, READ_PER_RUN), READ_CONCURRENCY, async (lead) => {
      if (failure !== null) return
      try {
        const sorted = await sortOne(lead, deps)
        await deps.saveStanding(lead, sorted, today)
        counts.read += 1
        if (sorted.audience === 'local') counts.local += 1
        if (sorted.audience === 'shop') counts.shops += 1
      } catch (error) {
        // The model or the base does not answer: it would not for the next one either.
        failure ??= messageOf(error)
      }
    })
  } catch (error) {
    failure = messageOf(error)
  }
  return failure === null ? { status: 'done', ...counts } : { status: 'failed', message: failure, ...counts }
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

async function sortOne(lead: QueuedLead, deps: ReadingDeps): Promise<NewStanding> {
  const site = await deps.readSiteWords(lead.siteUrl)
  const answer = site && (await deps.readBusiness(site.text))
  if (!site || !answer) return { outcome: 'unreadable' }
  const { audience, trade, town } = checkBusiness(answer, site.text)
  switch (audience) {
    case 'shop':
      return { audience, ...sortShop(answer, site.text) }
    case 'local':
      if (!trade) return { audience, outcome: 'no_trade', town }
      return { audience, trade, town, outcome: town ? 'waiting' : 'no_town' }
    default:
      return { audience, outcome: audience, trade, town }
  }
}
