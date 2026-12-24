import { NextRequest, NextResponse } from 'next/server'
import { createCampaign, getAnalysisRunById } from '@/lib/db'
import { normalizeCommunes } from '@/lib/geo/locations'
import { isNationalRequest, targetCommunes } from '@/lib/geo/scope'
import type { AnalysisRun, CreateCampaignPayload } from '@/lib/types'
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

/**
 * The last step of the wizard: the campaign the form describes. Nothing is
 * planned here (M5b): a page starts from a validated subject, so the operator
 * first fills the offer sheet, then chooses the subjects.
 *
 * The campaign comes back WITHOUT the site credentials.
 */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const body = await req.json()
    const analysisRun = await getAnalysisRunById(id)
    if (!analysisRun) {
      return NextResponse.json({ error: 'Analyse introuvable' }, { status: 404 })
    }

    const campaign = await createCampaign(campaignFromAnalysis(body, analysisRun))
    return NextResponse.json({ campaign })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Creation de la campagne impossible' },
      { status: 500 }
    )
  }
}

function campaignFromAnalysis(body: Record<string, unknown>, analysisRun: AnalysisRun): CreateCampaignPayload {
  const siteId = String(body.site_id || analysisRun.site_id || '')
  if (!siteId) throw new Error('site_id requis pour creer la campagne')

  // National: no commune, no department (lib/geo/scope.ts).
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
    : seedsOf(analysisRun)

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

/** Words picked in the competitors' titles without an AI to sort them are no seed for a keyword research. */
function seedsOf({ analysis_data: { gapAnalysis } }: AnalysisRun): string[] {
  return gapAnalysis.source === 'fallback' ? [] : gapAnalysis.missingKeywords.slice(0, 5)
}

function splitList(value: unknown) {
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean)
  return String(value || '').split(/[\n,]/).map((item) => item.trim()).filter(Boolean)
}
