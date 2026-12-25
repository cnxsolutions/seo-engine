import { toSitePagePayloads } from '@/lib/analyzer/to-site-pages'
import { crawlWebsite } from '@/lib/analyzer/crawler'
import {
  createCyclePlan,
  getCampaignsWithExpiringCycles,
  updateCampaign,
  updateCyclePlan,
  upsertSitePages,
} from '@/lib/db'
import { indexSitePages } from '@/src/adapters/rag/VectorIndexingService'
import { applyStartedPlan, releaseReplacedSlots } from '@/lib/keyword-requests/progress'
import { campaignCanPlan, generateBriefPlan } from '@/lib/planning/brief-plan'
import { cycleDaysOf, installPlanSlots, planItemActionKind, slotsFromPlan } from './editorial'
import type { Campaign, CyclePlan, PlanItemBrief } from '@/lib/types'

/**
 * Pages the renewal crawl is allowed to read.
 *
 * Same figure as the ceiling `loadSiteInventory` uses to decide `truncated`, so
 * "the crawl stopped early" and "the inventory admits it is incomplete" are the
 * same fact rather than two thresholds that drift apart.
 */
const RENEWAL_CRAWL_MAX_PAGES = 300

/**
 * A renewal that fails is tried again every quarter of an hour. The site is not
 * read again each time: a crawl of the day is as good as a new one.
 */
const RENEWAL_CRAWL_MAX_AGE_MS = 24 * 60 * 60 * 1000

export async function checkCycleCompletion() {
  const now = new Date().toISOString()
  const expiringCycles = await getCampaignsWithExpiringCycles(now)

  // A plan the operator replaced by another one before its end is over: renewed,
  // it would delete the slots of the cycle that took its place.
  const replaced = expiringCycles.filter((cyclePlan) => cyclePlan.campaign && cyclePlan.campaign.current_cycle_id !== cyclePlan.id)
  await Promise.all(replaced.map((cyclePlan) => updateCyclePlan(cyclePlan.id, { status: 'completed' })))

  // A paused campaign gets no new page before its operator resumes it.
  const renewals = expiringCycles.filter(
    ({ campaign, id }) => campaign?.is_active && campaign.cycle_auto_renew && campaign.current_cycle_id === id
  )

  // A renewal re-crawls the site and calls the model: one campaign whose site is
  // unreachable must not stop the others from getting their next cycle. The
  // rejection is journalled rather than swallowed — a cycle that silently never
  // renews looks exactly like a campaign that has nothing left to publish.
  const results = await Promise.allSettled(
    renewals.map((cyclePlan) => endCycleAndStartNew(cyclePlan.campaign, cyclePlan))
  )

  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.error(
        '[ERROR] [cycle] Cycle renewal failed for campaign',
        renewals[index].campaign?.id,
        result.reason instanceof Error ? result.reason.message : result.reason
      )
    }
  })
}

export async function endCycleAndStartNew(campaign: Campaign, currentCycle: CyclePlan) {
  // 1. Is there a page to write? Without a validated subject nor a waiting
  // request, the cycle stays as it is: nothing is published, the « Sujets »
  // screen says why, and the first subject the operator validates starts the
  // next one within a quarter of an hour (PLAN-4).
  if (!(await campaignCanPlan(campaign.id))) {
    console.warn(`[cycle] campagne ${campaign.id} : cycle terminé, plus de sujet validé. Le suivant attend.`)
    return
  }

  // 2. Re-crawl the site to detect new pages and changes
  const crawledAt = campaign.last_crawl_at ? Date.parse(campaign.last_crawl_at) : 0
  if (campaign.site?.url && Date.now() - crawledAt > RENEWAL_CRAWL_MAX_AGE_MS) {
    // 300 rather than 50, aligned with the ceiling the inventory uses to decide
    // `truncated`. At 50 the renewal saw a sixth of a real client site and the
    // rest was invisible to every slug decision of the next cycle — a page the
    // crawl never reached is a page the engine will happily write over.
    const crawlResult = await crawlWebsite({
      siteUrl: campaign.site.url,
      maxPages: RENEWAL_CRAWL_MAX_PAGES,
      followLinks: true,
    })

    // Said out loud rather than counted silently: past the ceiling the inventory
    // stops claiming to know the site, and the operator is the only one who can
    // decide whether that matters.
    if (crawlResult.truncated) {
      console.warn(
        `[cycle-manager] crawl plafonne a ${RENEWAL_CRAWL_MAX_PAGES} pages pour ${campaign.site.url} :` +
          ` l'inventaire du prochain cycle sera incomplet.`
      )
    }

    const siteId = campaign.site_id

    if (crawlResult.pages.length > 0 && siteId) {
      const sitePages = toSitePagePayloads(siteId, crawlResult)

      // The cast covers the `|| null` fallbacks above, and only those: `SitePage`
      // types its optional strings as `string | undefined`, while `null` is what
      // actually CLEARS a column the crawl no longer finds. The fields added by
      // migration 018 are declared on `CreateSitePagePayload`, so they are not
      // what it is hiding — a cast is how a column gets lost, and this one is
      // bounded on purpose.
      // Journalise plutot qu'avale : un echec d'ecriture ici laissait
      // l'inventaire vide sans qu'aucune trace n'existe nulle part. Le cycle
      // continue — un inventaire absent degrade, il ne bloque pas — mais il
      // devient diagnosticable.
      await upsertSitePages(siteId, sitePages as Parameters<typeof upsertSitePages>[1]).catch(
        (error: unknown) => {
          console.error(
            `[cycle] site_pages non ecrit site=${siteId}:`,
            error instanceof Error ? error.message : error
          )
          return null
        }
      )

      // Refresh the vector index with what the re-crawl just found. This is the
      // second of the two crawl paths that run in production (the other is
      // /api/analysis-runs); both must index or the store only ever holds
      // whatever the very first crawl saw.
      //
      // Never fails the cycle: `indexSitePages` reports errors instead of
      // throwing, and a stale index is not a reason to block a cycle renewal.
      const indexing = await indexSitePages(siteId, { source: 'crawl' })
      if (indexing.errors.length > 0) {
        console.warn(`[cycle-manager] indexation partielle site=${siteId}:`, indexing.errors.join(' | '))
      }
    }

    await updateCampaign(campaign.id, { last_crawl_at: new Date().toISOString() })
  }

  // 3. Generate the new plan (auto-confirmed since cycle_auto_renew=true). It
  // reads the site itself, right after this crawl updated it.
  const cycleDays = cycleDaysOf(campaign)
  const plan = await generateBriefPlan(campaign)
  if (plan.kind !== 'planned') {
    console.warn(`[cycle] campagne ${campaign.id} : aucun plan (${plan.kind}). Le cycle terminé reste en place.`)
    return
  }
  const { items } = plan

  // 4. The cycle that ends is closed only now: a plan that could not be written
  // leaves it as it was, and the next pass tries again.
  await updateCyclePlan(currentCycle.id, { status: 'completed' })

  const newPlan = await createCyclePlan({
    campaign_id: campaign.id,
    cycle_number: currentCycle.cycle_number + 1,
    status: 'executing',
    cycle_duration_days: cycleDays,
    cycle_started_at: new Date().toISOString(),
    cycle_ends_at: new Date(Date.now() + cycleDays * 24 * 60 * 60 * 1000).toISOString(),
    plan_data: items,
    ...planTotals(items),
    crawl_completed_at: new Date().toISOString(),
  })

  // 5. Create editorial slots from plan
  await installPlan(campaign, newPlan, items)

  // 6. Update campaign
  await updateCampaign(campaign.id, { current_cycle_id: newPlan.id })
}

export function planTotals(items: readonly PlanItemBrief[]): Pick<CyclePlan, 'total_pages' | 'total_estimated_words'> {
  return {
    total_pages: items.length,
    total_estimated_words: items.reduce((sum, item) => sum + item.estimated_word_count, 0),
  }
}

/**
 * The slots of the plan that starts replace the campaign's unproduced ones, and
 * the client requests learn what became of them (docs/cadrage.md § 3.5). Both
 * ways a cycle starts come through here — confirmed by hand (startCycle) and
 * renewed (endCycleAndStartNew) — so neither can forget the requests.
 *
 * The requests never stop a cycle: a failed step is journalled, and the next
 * pass of the requests task catches what it left behind (a slot gone with its
 * plan sends its request back to the queue from there too).
 *
 * Returns the items that kept their place.
 */
async function installPlan(
  campaign: Campaign,
  plan: Pick<CyclePlan, 'id' | 'created_at'>,
  planItems: PlanItemBrief[],
): Promise<PlanItemBrief[]> {
  const installed = await replaceSlots(campaign.id, planItems)

  // A subject decided otherwise while the plan was a draft took no slot: the plan does not announce its page.
  const items = planItems.filter((item) => planItemActionKind(item) !== 'create' || installed.has(item.id))
  if (items.length < planItems.length) {
    console.warn(`[cycle] campagne ${campaign.id} : ${planItems.length - items.length} page(s) retirée(s) du plan, leur sujet n'est plus libre`)
    await updateCyclePlan(plan.id, { plan_data: items, ...planTotals(items) })
  }

  // AFTER the slots: a request withdrawn while the plan was a draft has its slot set aside.
  await applyStartedPlan({ campaignId: campaign.id, planId: plan.id, plannedAt: plan.created_at, items })
    .then(({ written, setAside }) => {
      if (written > 0 || setAside > 0) {
        console.log(`[cycle] demandes du client : ${written} mise(s) a jour, ${setAside} creneau(x) ecarte(s) (campagne ${campaign.id})`)
      }
    })
    .catch((error: unknown) => {
      console.error(`[cycle] demandes du client non mises a jour (campagne ${campaign.id}) :`,
        error instanceof Error ? error.message : error)
    })
  return items
}

/** The campaign's unproduced slots leave, those of `items` take their place. Returns the items that got one. */
async function replaceSlots(campaignId: string, items: readonly PlanItemBrief[]): Promise<Set<string>> {
  // BEFORE the slots are replaced: a request planned on a slot nobody produced keeps its place.
  await releaseReplacedSlots(campaignId).catch((error: unknown) => {
    console.error(`[cycle] demandes des creneaux remplaces non rendues a la file (campagne ${campaignId}) :`,
      error instanceof Error ? error.message : error)
  })
  return installPlanSlots(campaignId, slotsFromPlan(items))
}

/** Returns the items of the plan that kept their place in the calendar. */
export async function startCycle(campaign: Campaign, plan: Pick<CyclePlan, 'id' | 'created_at'>, planItems: PlanItemBrief[]): Promise<PlanItemBrief[]> {
  const now = new Date()
  const endsAt = new Date(now.getTime() + cycleDaysOf(campaign) * 24 * 60 * 60 * 1000)

  // Update plan to executing
  await updateCyclePlan(plan.id, {
    status: 'executing',
    cycle_started_at: now.toISOString(),
    cycle_ends_at: endsAt.toISOString(),
  })

  // Create editorial calendar slots
  const installed = await installPlan(campaign, plan, planItems)

  // Update campaign
  await updateCampaign(campaign.id, { current_cycle_id: plan.id })

  // Its slots are gone: the plan it replaces is over, and no longer counts in the site's period.
  if (campaign.current_cycle_id && campaign.current_cycle_id !== plan.id) {
    await updateCyclePlan(campaign.current_cycle_id, { status: 'completed' })
  }
  return installed
}

/**
 * The pages still planned leave the calendar, and their plan is over: neither
 * the scheduler nor a renewal finds anything of it afterwards. Their subjects
 * go back to the queue.
 */
export async function clearPlan(campaign: Pick<Campaign, 'id' | 'current_cycle_id'>): Promise<void> {
  await replaceSlots(campaign.id, [])
  if (!campaign.current_cycle_id) return
  await updateCampaign(campaign.id, { current_cycle_id: null })
  await updateCyclePlan(campaign.current_cycle_id, { status: 'cancelled' })
}
