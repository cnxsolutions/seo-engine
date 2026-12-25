// ─────────────────────────────────────────────────────────────────────────────
// What the « Sujets » screen says of one campaign (U3, docs/cadrage-ux.md)
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────
//
// The five steps of a campaign, in words, and what launching its writing would
// do. Where the campaign stands is campaignState's answer (./state.ts), the
// home's own.

import { clockLabel, dayLabel, pastDayLabel, researchState } from '@/lib/keywords/labels'
import type { ResearchSummary } from '@/lib/keywords/subjects'
import { requestQuota } from '@/src/core/domain/keyword-requests/consumption'
import { CAMPAIGN_STEPS, campaignState, counted, pageTime, toPlan, type CampaignStepId, type HomeCampaign } from './state'

/** What the home does not need to know of a campaign. */
export interface CampaignSetup {
  /** Services of the validated offer sheet. */
  services: number | null
  /** The last research turned into subjects. */
  built: { at: string | null; summary: Partial<ResearchSummary> } | null
  /** « une page tous les 2 jours, à 9 h » */
  rhythm: string
  /** « manuelle, après relecture » */
  publication: string
}

export interface CampaignStep {
  id: CampaignStepId
  title: string
  detail: string
  /** `yours`: the operator is awaited there, whatever else goes on. */
  tone: 'done' | 'current' | 'yours' | 'later'
}

const TITLES: Readonly<Record<CampaignStepId, string>> = {
  offer: 'Fiche offre',
  research: 'Recherche Google',
  choice: 'Votre choix',
  writing: 'Écriture',
  results: 'Résultats',
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export function campaignSteps(campaign: HomeCampaign, setup: CampaignSetup, now: Date): CampaignStep[] {
  const { offerValidated, subjects } = campaign
  const current = campaignState(campaign, now)
  const researching = researchState(campaign, now)?.running ?? false
  const details: Readonly<Record<CampaignStepId, string>> = {
    offer: offerDetail(campaign, setup),
    research: researchDetail(campaign, setup, now),
    choice: choiceDetail(campaign, setup),
    writing: writingDetail(campaign, setup, now),
    results: subjects.published > 0 ? counted(subjects.published, 'page') + ' en ligne' : 'Mesurés 30 jours après chaque page',
  }
  const done: Readonly<Record<CampaignStepId, boolean>> = {
    offer: offerValidated,
    research: setup.built !== null && !researching,
    choice: subjects.proposed === 0 && subjects.validated + subjects.published > 0,
    writing: false,
    results: false,
  }
  const tone = (id: CampaignStepId): CampaignStep['tone'] => {
    if (id === 'choice' && subjects.proposed > 0) return 'yours'
    if (id === current.step) return current.yours ? 'yours' : 'current'
    return done[id] ? 'done' : 'later'
  }
  return CAMPAIGN_STEPS.map(({ id }) => ({ id, title: TITLES[id], detail: details[id], tone: tone(id) }))
}

function offerDetail({ offerValidated }: HomeCampaign, { services }: CampaignSetup): string {
  if (!offerValidated) return 'À valider : elle dit ce que vend l’entreprise'
  return services ? `Validée, ${counted(services, 'service')}` : 'Validée'
}

function researchDetail(campaign: HomeCampaign, { built }: CampaignSetup, now: Date): string {
  const state = researchState(campaign, now)
  if (!state) return campaign.offerValidated ? 'Pas encore lancée' : 'Après la fiche offre'
  if (state.running || campaign.research?.status === 'failed') return state.title
  const { studied } = built?.summary ?? {}
  return [built?.at && `Finie ${pastDayLabel(built.at, now)}`, studied !== undefined && `${counted(studied, 'recherche', 'étudiée')}`].filter(Boolean).join(', ') || 'Finie'
}

function choiceDetail({ subjects: { proposed, validated, published } }: HomeCampaign, { built }: CampaignSetup): string {
  if (proposed > 0) return `${counted(proposed, 'sujet')} à décider`
  if (validated + published > 0) return 'Tout est décidé'
  return built ? 'Aucun sujet à décider' : 'Quand la recherche sera finie'
}

function writingDetail({ active, pages }: HomeCampaign, { rhythm, publication }: CampaignSetup, now: Date): string {
  const when = pages.writing > 0
    ? 'Une page s’écrit en ce moment'
    : !active
      ? 'En pause : aucune page ne s’écrit'
      : pages.next
        ? `Prochaine page ${pageTime(pages.next, now)}, ${counted(pages.planned, 'prévue')} en tout`
        : capital(rhythm)
  return `${when}. Publication ${publication}.`
}

// ─── « Lancer l'écriture » ───────────────────────────────────────────────────

export interface WritingOffer {
  title: string
  body: string
  /** No day to write on: the button would be refused. */
  blocked: boolean
}

/**
 * What the button would do now; null when launching would change nothing. The
 * plan takes the client's requests first, a third of the days at most, then
 * every chosen subject, those already planned included, best first
 * (lib/planning/brief-plan.ts): a subject the running plan had no day for only
 * gets one by ranking before a planned one.
 */
export function writingOffer({ campaign, requests, planFull, outranks, days, minutes, now }: {
  campaign: Pick<HomeCampaign, 'active' | 'subjects' | 'pages'>
  /** Client requests waiting for a page. */
  requests: number
  /** The running plan took every day it had. */
  planFull: boolean
  /** A chosen subject without a page ranks before one that has its page planned. */
  outranks: boolean
  /** The days a plan written now would fill, `YYYY-MM-DD`. */
  days: readonly string[]
  /** The hour of the campaign, in minutes. */
  minutes: number
  now: Date
}): WritingOffer | null {
  const { active, subjects, pages } = campaign
  const chosen = toPlan(campaign)
  const waiting = chosen + (pages.planned === 0 ? requests : 0)
  if (waiting === 0) return null
  if (active && subjects.planned > 0 && planFull && !outranks) return null
  if (days.length === 0) {
    return {
      title: `${counted(waiting, 'page')} à écrire, aucun jour prévu`,
      body: 'Le rythme de la campagne ne laisse aucun jour d’écriture : changez-le dans « Modifier la campagne ».',
      blocked: true,
    }
  }

  const wanted = Math.min(requests, requestQuota(days.length)) + chosen + subjects.planned
  const count = Math.min(days.length, wanted)
  const first = `${dayLabel(days[0], now)} à ${clockLabel(minutes)}`
  const sentences = [
    count === 1 ? `${capital(first)}.` : `La première ${first}, la dernière ${dayLabel(days[count - 1], now)}.`,
    wanted > count && `${counted(wanted - count, 'autre')} ${wanted - count > 1 ? 'suivront' : 'suivra'} après.`,
    subjects.planned > 0 && 'Les pages déjà prévues sont reclassées avec elles.',
    !active && 'La campagne reprend en même temps.',
  ]
  return { title: `${counted(count, 'page')} à écrire`, body: sentences.filter(Boolean).join(' '), blocked: false }
}
