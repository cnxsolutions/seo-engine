import { NextRequest, NextResponse } from 'next/server'
import { createCampaign, createCyclePlan, getAnalysisRunById, getCampaignByIdSafe, getLatestCyclePlan, updateCampaign, updateCyclePlan } from '@/lib/db'
import { normalizeCommunes } from '@/lib/geo/locations'
import { isNationalRequest, plannablePageTypes, targetCommunes } from '@/lib/geo/scope'
import type { Campaign, CreateCampaignPayload, PageType } from '@/lib/types'
import { generateBriefPlan } from '@/lib/planning/brief-plan'
import { DEFAULT_GENERATION_MODEL } from '@/lib/ai/provider'

const FREQUENCY_TO_HOURS: Record<string, number> = {
  manual: 0,
  daily: 24,
  every_2_days: 48,
  every_3_days: 72,
  weekly: 168,
  biweekly: 336,
  monthly: 720,
  custom: 0,
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const body = await req.json()
    const analysisRun = await getAnalysisRunById(id)

    if (!analysisRun) {
      return NextResponse.json({ error: 'Analyse introuvable' }, { status: 404 })
    }

    // Both branches yield a campaign WITHOUT the site credentials: this handler
    // returns `campaign` in its response body, and planning never publishes.
    //
    // « Générer le plan » used to create a campaign at EVERY click: going back to
    // fix a commune and planning again left two campaigns on the same site, each
    // with a draft plan announcing the same addresses as free. The wizard now
    // sends back the campaign it received, and it is reused — updated with the
    // form — as long as nothing has launched it.
    const payload = campaignFromAnalysis(body, analysisRun)
    if (!payload) {
      return NextResponse.json({ error: 'Analyse introuvable' }, { status: 404 })
    }
    const reused = body.campaign_id ? await reuseWizardCampaign(String(body.campaign_id), payload) : null
    if (reused && 'refusal' in reused) {
      return NextResponse.json({ error: reused.refusal }, { status: reused.status })
    }
    const campaign = reused ? reused.campaign : await createCampaign(payload)

    if (!campaign) {
      return NextResponse.json({ error: 'Campagne introuvable' }, { status: 404 })
    }

    const cycleDays = Number(body.cycle_duration_days) || 14
    const planItems = await generateBriefPlan({
      campaign,
      cycleDays,
      analysisRun,
    })

    if (planItems.length === 0) {
      return NextResponse.json({ error: 'Impossible de generer un plan avec cette frequence.' }, { status: 422 })
    }

    const latest = await getLatestCyclePlan(campaign.id)
    const totalWords = planItems.reduce((sum, item) => sum + item.estimated_word_count, 0)
    const draft = {
      status: 'draft' as const,
      cycle_duration_days: cycleDays,
      plan_data: planItems,
      total_pages: planItems.length,
      total_estimated_words: totalWords,
      crawl_completed_at: new Date().toISOString(),
    }
    // The wizard's own draft is REPLACED, not stacked: one campaign, one plan to
    // confirm, still cycle 1 — and the plan id the page already holds stays valid.
    if (latest?.status === 'draft') {
      await updateCyclePlan(latest.id, draft)
      return NextResponse.json({ success: true, campaign, plan: { ...latest, ...draft } })
    }

    const plan = await createCyclePlan({
      campaign_id: campaign.id,
      cycle_number: latest ? latest.cycle_number + 1 : 1,
      ...draft,
    })

    return NextResponse.json({ success: true, campaign, plan })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Erreur generation plan' },
      { status: 500 }
    )
  }
}

/**
 * The campaign this wizard already created, brought up to date with the form.
 *
 * Refused once it is launched (a current cycle, or a plan past the draft): a
 * running campaign is edited from its own screen, never rewritten by a wizard
 * left open in another tab. Refused too on another site than the form's.
 */
async function reuseWizardCampaign(
  campaignId: string,
  payload: CreateCampaignPayload
): Promise<{ campaign: NonNullable<Awaited<ReturnType<typeof getCampaignByIdSafe>>> } | { refusal: string; status: number }> {
  const existing = await getCampaignByIdSafe(campaignId)
  if (!existing) return { refusal: 'Campagne introuvable', status: 404 }
  if (existing.site_id !== payload.site_id) {
    return { refusal: 'Cette campagne appartient à un autre site : relancez l’assistant depuis le début.', status: 409 }
  }
  const latest = await getLatestCyclePlan(existing.id)
  if (existing.current_cycle_id || (latest && latest.status !== 'draft')) {
    return { refusal: 'Cette campagne est déjà lancée : modifiez-la depuis sa page.', status: 409 }
  }

  await updateCampaign(existing.id, formFieldsOf(payload))
  const updated = await getCampaignByIdSafe(existing.id)
  return updated ? { campaign: updated } : { refusal: 'Campagne introuvable', status: 404 }
}

/** What a campaign's own life sets — activation, current cycle, renewal, last crawl — and no form rewrites. */
const LIFECYCLE_FIELDS = [
  'site_id',
  'is_active',
  'current_cycle_id',
  'cycle_auto_renew',
  'last_crawl_at',
  'system_prompt',
] as const satisfies readonly (keyof Campaign)[]

/** The form's part of a campaign, for an update. */
function formFieldsOf(payload: CreateCampaignPayload): Partial<Campaign> {
  const form: Partial<Campaign> = { ...payload }
  for (const field of LIFECYCLE_FIELDS) delete form[field]
  return form
}

/** The campaign the form describes, as it would be created. `null` without an analysis. */
function campaignFromAnalysis(body: Record<string, unknown>, analysisRun: Awaited<ReturnType<typeof getAnalysisRunById>>): CreateCampaignPayload | null {
  if (!analysisRun) return null
  const siteId = String(body.site_id || analysisRun.site_id || '')
  if (!siteId) throw new Error('site_id requis pour creer la campagne')

  // National: no commune, no department, no local pack (lib/geo/scope.ts).
  const listed = splitList(body.communes).length ? splitList(body.communes) : analysisRun.input.targetCities ?? []
  const national = isNationalRequest(body.scope, listed)
  // Blank is valid: each commune's department is resolved on its own
  // (lib/geo/departments.ts); this one is only the fallback for a zone name.
  const department = national ? '' : String(body.department || '').trim()
  const communes = national ? [] : normalizeCommunes(targetCommunes(listed), department)
  if (!national && communes.length === 0) throw new Error('Au moins une commune réelle est requise — pour une activité sans ville, choisissez la portée nationale.')

  const scheduleFrequency = String(body.schedule_frequency || 'every_2_days')
  const keywords = splitList(body.keywords).length
    ? splitList(body.keywords)
    : analysisRun.analysis_data.gapAnalysis.missingKeywords.slice(0, 5)

  return {
    site_id: siteId,
    name: String(body.name || `SEO ${body.business_type || analysisRun.input.businessType || 'Campagne'}`),
    business_type: String(body.business_type || analysisRun.input.businessType || 'service'),
    business_name: String(body.business_name || analysisRun.input.businessName || 'Business'),
    keywords,
    department,
    communes,
    frequency_hours: Number(body.frequency_hours) || FREQUENCY_TO_HOURS[scheduleFrequency] || 0,
    schedule_frequency: scheduleFrequency as 'manual' | 'daily' | 'every_2_days' | 'every_3_days' | 'weekly' | 'biweekly' | 'monthly' | 'custom',
    schedule_days: Array.isArray(body.schedule_days) ? body.schedule_days as number[] : [],
    schedule_time: String(body.schedule_time || '09:00'),
    ai_model: String(body.ai_model || DEFAULT_GENERATION_MODEL),
    page_types: plannablePageTypes({
      communes,
      page_types: Array.isArray(body.page_types) ? body.page_types as PageType[] : ['pillar', 'child', 'local_pack'],
    }),
    publish_status: (body.publish_status as 'publish' | 'draft' | 'pending') || 'draft',
    auto_publish: Boolean(body.auto_publish),
    target_length: Number(body.target_length) || 800,
    enable_external_links: body.enable_external_links !== false,
    external_link_count: Number(body.external_link_count) || 3,
    system_prompt: undefined,
    is_active: true,
    cycle_duration_days: Number(body.cycle_duration_days) || 14,
    current_cycle_id: undefined,
    cycle_auto_renew: true,
    last_crawl_at: new Date().toISOString(),
  }
}

function splitList(value: unknown) {
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean)
  return String(value || '').split(/[\n,]/).map((item) => item.trim()).filter(Boolean)
}
