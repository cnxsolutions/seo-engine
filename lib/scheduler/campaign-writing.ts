// ─────────────────────────────────────────────────────────────────────────────
// A campaign writes, pauses, resumes (U3, docs/cadrage-ux.md)
// SEO Engine - Scheduler. What the « Sujets » screen does to the calendar.
// ─────────────────────────────────────────────────────────────────────────────
//
// A campaign writes from the subjects its operator chose, and from nothing
// else. Launching plans them all again from tomorrow on, the best first,
// whatever was planned before; the campaign is made active LAST, once nothing
// of the previous plan is left in the calendar. So a campaign paused for three
// weeks never sends its late pages all at once, nor a page planned before the
// subjects existed.

import { createCyclePlan, getCampaignById, getLatestCyclePlan, updateCampaign } from '@/lib/db'
import { generateBriefPlan, type BriefPlan } from '@/lib/planning/brief-plan'
import type { Campaign } from '@/lib/types'
import { clearPlan, planTotals, startCycle } from './cycle-manager'
import { cycleDaysOf, planItemActionKind } from './editorial'

type Refusal = { kind: 'not_found' } | { kind: 'busy' }
type Launched = { kind: 'launched'; pages: number }

export type LaunchOutcome = Launched | Exclude<BriefPlan, { kind: 'planned' }> | Refusal
/** `pages`: planned on the way; none when no subject waits, or no day allows it. */
export type ResumeOutcome = { kind: 'resumed'; pages: number } | Refusal

/** A plan takes up to a minute to write: a second click meanwhile would write another one. One process, one set. */
const underWay = new Set<string>()

async function withCampaign<T>(campaignId: string, work: (campaign: Campaign) => Promise<T>): Promise<T | Refusal> {
  if (underWay.has(campaignId)) return { kind: 'busy' }
  underWay.add(campaignId)
  try {
    const campaign = await getCampaignById(campaignId)
    return campaign ? await work(campaign) : { kind: 'not_found' }
  } finally {
    underWay.delete(campaignId)
  }
}

/** Plans the pages of the chosen subjects. A paused campaign resumes with them. */
export function launchWriting(campaignId: string): Promise<LaunchOutcome> {
  return withCampaign(campaignId, launch)
}

async function launch(campaign: Campaign): Promise<Launched | Exclude<BriefPlan, { kind: 'planned' }>> {
  const written = await generateBriefPlan(campaign)
  if (written.kind !== 'planned') return written

  const latest = await getLatestCyclePlan(campaign.id)
  const plan = await createCyclePlan({
    campaign_id: campaign.id,
    cycle_number: latest ? latest.cycle_number + 1 : 1,
    status: 'draft',
    cycle_duration_days: cycleDaysOf(campaign),
    plan_data: written.items,
    ...planTotals(written.items),
  })
  const installed = await startCycle(campaign, plan, written.items)
  await activate(campaign)

  const pages = installed.filter((item) => planItemActionKind(item) === 'create').length
  console.log(`[ecriture] campagne ${campaign.id} : ${pages} page(s) prévue(s)`)
  return { kind: 'launched', pages }
}

/** Resumes a paused campaign: with its chosen subjects when it has some, with an empty calendar otherwise. */
export function resumeCampaign(campaignId: string): Promise<ResumeOutcome> {
  return withCampaign(campaignId, async (campaign) => {
    if (campaign.is_active) return { kind: 'resumed', pages: 0 }
    const launched = await launch(campaign)
    if (launched.kind === 'launched') return { kind: 'resumed', pages: launched.pages }
    await clearPlan(campaign)
    await activate(campaign)
    return { kind: 'resumed', pages: 0 }
  })
}

const activate = async (campaign: Campaign) => {
  if (!campaign.is_active) await updateCampaign(campaign.id, { is_active: true })
}

/** No new page is written until it resumes. False when the campaign does not exist. */
export async function pauseCampaign(campaignId: string): Promise<boolean> {
  if (!(await getCampaignById(campaignId))) return false
  await updateCampaign(campaignId, { is_active: false })
  return true
}
