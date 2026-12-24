import { NextRequest, NextResponse } from 'next/server'
import { createCyclePlan, getActiveCyclePlan, getCampaignById, getCyclePlanById, getLatestCyclePlan, updateCyclePlan } from '@/lib/db'
import { countQueue } from '@/lib/keywords/campaign-store'
import { generateBriefPlan, type BriefPlan } from '@/lib/planning/brief-plan'
import { planTotals, startCycle } from '@/lib/scheduler/cycle-manager'
import { planItemActionKind } from '@/lib/scheduler/editorial'
import type { PlanItemBrief } from '@/lib/types'

/**
 * /api/campaigns/<id>/plan — the cycle plan of a campaign.
 *
 *   GET     { plan, queue }   the plan, and how many subjects wait behind it
 *   POST    { plan, days }    writes a draft from the validated subjects (M5).
 *                             `days`: how many the calendar had to fill.
 *   PATCH   { action }        'confirm' starts the cycle, 'reject' drops the draft
 */

/** Why there is no plan, in the words of the « Stratégie » tab. */
const NO_PLAN: Readonly<Record<Exclude<BriefPlan['kind'], 'planned'>, string>> = {
  no_day: 'Aucun jour de publication dans ce cycle : choisissez une autre fréquence, ou un cycle plus long.',
  no_subject: 'Aucun sujet validé n’attend sa page : choisissez-en dans « Mots-clés », ou relancez la recherche.',
}

export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const [plan, queue] = await Promise.all([
      getActiveCyclePlan(id).then((active) => active ?? getLatestCyclePlan(id)),
      countQueue(id),
    ])
    return NextResponse.json({ plan, queue })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Erreur' }, { status: 500 })
  }
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const body = await req.json().catch(() => ({}))
    const cycleDays = body.cycle_duration_days || 14

    const campaign = await getCampaignById(id)
    if (!campaign) {
      return NextResponse.json({ error: 'Campagne introuvable' }, { status: 404 })
    }

    const startedAt = Date.now()
    console.log(`[plan] campagne ${id} : cycle de ${cycleDays} jours demande`)

    const written = await generateBriefPlan({ campaign, cycleDays })
    if (written.kind !== 'planned') {
      console.warn(`[plan] campagne ${id} : aucun plan (${written.kind})`)
      return NextResponse.json({ error: NO_PLAN[written.kind] }, { status: 422 })
    }

    const { items, days } = written
    const latest = await getLatestCyclePlan(id)
    const plan = await createCyclePlan({
      campaign_id: id,
      cycle_number: latest ? latest.cycle_number + 1 : 1,
      status: 'draft',
      cycle_duration_days: cycleDays,
      plan_data: items,
      ...planTotals(items),
    })

    console.log(
      `[plan] ✓ campagne ${id}, cycle ${plan.cycle_number} : ${items.length} page(s) pour ${days} jour(s), ` +
        `${((Date.now() - startedAt) / 1000).toFixed(1)}s`
    )
    return NextResponse.json({ plan, days })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Erreur' }, { status: 500 })
  }
}

/** A draft written before M5 plans pages nobody chose: neither a subject nor a client asked for them. */
function plansUnchosenPage(items: readonly PlanItemBrief[]): boolean {
  return items.some((item) => planItemActionKind(item) === 'create' && !item.subject_id && !item.client_request_id)
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const { action, plan_id } = await req.json()

    const campaign = await getCampaignById(id)
    if (!campaign) {
      return NextResponse.json({ error: 'Campagne introuvable' }, { status: 404 })
    }

    const plan = plan_id
      ? await getCyclePlanById(plan_id)
      : await getActiveCyclePlan(id)

    if (!plan || plan.campaign_id !== id) {
      return NextResponse.json({ error: 'Aucun plan actif' }, { status: 404 })
    }

    if (action === 'confirm') {
      if (plansUnchosenPage(plan.plan_data)) {
        return NextResponse.json(
          { error: 'Ce plan date d’avant le choix des sujets : régénérez-le, il partira des sujets validés.' },
          { status: 409 }
        )
      }
      await startCycle(campaign, plan, plan.plan_data)
      return NextResponse.json({ success: true, message: 'Cycle demarré' })
    }

    if (action === 'reject') {
      await updateCyclePlan(plan.id, { status: 'cancelled' })
      return NextResponse.json({ success: true, message: 'Plan annulé' })
    }

    return NextResponse.json({ error: 'Action inconnue' }, { status: 400 })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Erreur' }, { status: 500 })
  }
}
