// ─────────────────────────────────────────────────────────────────────────────
// Sujet de remplacement, le service (L13)
// SEO Engine - Planning
// ─────────────────────────────────────────────────────────────────────────────
//
// Le creneau dont le sujet est deja pris (replacement-subject.ts) recoit un
// brief neuf sur une requete encore libre, ecrit par LA MEME fonction que les
// briefs du plan (writePlanBriefs), contre la meme connaissance du site plus
// les briefs du cycle en cours ; puis replace_slot_subject (032) le pose dans
// le plan et le creneau ensemble. Le passage suivant du planificateur ecrit la
// page.
//
// Rien ici ne perd une page : la page refusee reste stockee, et toute sortie
// qui n'est pas « remplace » laisse le creneau tel qu'il etait, avec son motif.

import { getRunningPlan, type RunningPlan } from '@/lib/keyword-requests/repository'
import { resolveTargetCity } from '@/lib/geo/scope'
import {
  businessWordsOf,
  campaignCityNames,
  decideForSlot,
  loadPlanningKnowledge,
  withCycleBriefs,
  writePlanBriefs,
  type PlannedSubject,
  type PlanningKnowledge,
  type PlanSlot,
} from '@/lib/planning/brief-plan'
import {
  replaceSlotSubject,
  type ReplaceSlotSubjectOutcome,
  type ReplaceSlotSubjectParams,
} from '@/lib/scheduler/editorial'
import type { Campaign, EditorialSlot, PlanItemBrief } from '@/lib/types'
import type { SiteInventory } from '@/src/core/domain/existing/inventory'
import { keywordGuardsOf } from './distinct-angle'
import {
  blockingAvoidedPage,
  MAX_SUBJECT_REPLACEMENTS,
  replacementCandidates,
  subjectReplacedNote,
  takenBeforeWriting,
  takenSubjectReason,
  type CandidateSource,
  type TakenSubject,
} from './replacement-subject'

/** Les briefs payes au plus pour un remplacement : un par requete candidate essayee. */
export const MAX_BRIEFS_PER_REPLACEMENT = 2

/** Pourquoi le creneau garde son sujet — ce que dit le journal. */
export type KeptReason =
  | 'NO_CYCLE'
  | 'CLIENT_REQUEST'
  | 'CAP_REACHED'
  | 'NO_CANDIDATE'
  | 'NO_BRIEF'
  | 'SLOT_MOVED'

export type ReplacementOutcome =
  | { kind: 'replaced'; keyword: string; source: CandidateSource; note: string }
  | { kind: 'kept'; reason: KeptReason }

export const KEPT_REASON_LABELS: Readonly<Record<KeptReason, string>> = {
  NO_CYCLE: 'aucun cycle ne tourne sur cette campagne',
  CLIENT_REQUEST: "le sujet est celui d'une demande du client, il ne se remplace pas sans lui",
  CAP_REACHED: `le créneau a déjà changé ${MAX_SUBJECT_REPLACEMENTS} fois de sujet`,
  NO_CANDIDATE: "aucune requête libre du métier n'a été trouvée",
  NO_BRIEF: "aucun brief n'a passé les gardes du plan",
  SLOT_MOVED: 'le créneau a été repris entre-temps',
}

/** Le creneau tel que le planificateur le lit. */
export type ReplacementSlot = Pick<EditorialSlot, 'id' | 'plan_item_id' | 'scheduled_date' | 'page_type' | 'target_city' | 'generation_id'>

/** Ce que le remplacement lit et ecrit dehors : injectable pour les tests. */
export interface ReplacementDeps {
  getPlan(planId: string): Promise<RunningPlan | null>
  loadKnowledge(campaign: Campaign): Promise<PlanningKnowledge>
  writeBrief(knowledge: PlanningKnowledge, subject: PlannedSubject): Promise<PlanItemBrief | null>
  replace(params: ReplaceSlotSubjectParams): Promise<ReplaceSlotSubjectOutcome>
  now(): Date
}

export const defaultReplacementDeps: ReplacementDeps = {
  getPlan: getRunningPlan,
  // Sans relire la SERP des requetes racines : le plan l'a mesuree au debut du
  // cycle, et la relire depenserait le quota SerpApi pour un seul brief.
  loadKnowledge: (campaign) => loadPlanningKnowledge({ campaign, serpEvidence: [] }),
  writeBrief: async (knowledge, subject) => (await writePlanBriefs(knowledge, [subject]))[0] ?? null,
  replace: replaceSlotSubject,
  now: () => new Date(),
}

export interface ReplaceTakenSubjectInput {
  campaign: Campaign
  slot: ReplacementSlot
  /** Le brief du sujet abandonne ; null quand le plan ne l'a plus. */
  refusedBrief: PlanItemBrief | null
  taken: TakenSubject
  expectedStatus: ReplaceSlotSubjectParams['expectedStatus']
  /** La generation que le creneau designe maintenant : la refusee, ou aucune avant redaction. */
  generationId: string | null
}

/**
 * Donner au creneau un sujet que le site ne couvre pas encore.
 *
 * Un remplacement a la fois par campagne : deux creneaux refuses dans le meme
 * passage liraient le meme plan et choisiraient la meme requete. Le second
 * attend que le premier ait ecrit, puis relit le plan.
 */
export async function replaceTakenSubject(
  input: ReplaceTakenSubjectInput,
  deps: ReplacementDeps = defaultReplacementDeps,
): Promise<ReplacementOutcome> {
  const { campaign, slot, refusedBrief } = input
  const planId = campaign.current_cycle_id
  const oldItemId = slot.plan_item_id
  if (!planId || !oldItemId) return kept('NO_CYCLE')
  if (refusedBrief?.client_request_id) return kept('CLIENT_REQUEST')

  const previous = refusedBrief?.replaced_subjects ?? []
  if (previous.length >= MAX_SUBJECT_REPLACEMENTS) return kept('CAP_REACHED')

  return oneAtATime(campaign.id, async () => {
    const plan = await deps.getPlan(planId)
    if (!plan) return kept('NO_CYCLE')

    const knowledge = withCycleBriefs(await deps.loadKnowledge(campaign), plan.items)
    const city = resolveTargetCity(campaign, slot.target_city ?? undefined)
    const avoid = blockingAvoidedPage(input.taken, knowledge.inventory)

    const candidates = replacementCandidates({
      taken: input.taken,
      tried: previous.map(subject => subject.keyword),
      sources: {
        emergingQueries: [...(knowledge.signals?.emergingQueries ?? [])]
          .sort((a, b) => b.impressions - a.impressions)
          .map(entry => entry.query),
        planSuggestions: knowledge.suggestions,
      },
      businessWords: businessWordsOf(campaign, knowledge.existingKeywords),
      city,
      cityNames: [...knowledge.cityTokens, city].filter(Boolean),
      inventory: knowledge.inventory,
      guards: keywordGuardsOf(knowledge.existingKeywords, knowledge.signals),
      avoid,
      brand: campaign.business_name,
    })
    if (candidates.length === 0) return kept('NO_CANDIDATE')

    for (const candidate of candidates.slice(0, MAX_BRIEFS_PER_REPLACEMENT)) {
      const decided = decideForSlot(seedSlot(campaign, slot, candidate.keyword), knowledge)
      if (decided.action.kind !== 'create') continue

      // Un modele injoignable laisse le creneau tel qu'il etait : c'est une
      // requete de moins essayee, pas une panne du planificateur.
      // La requete candidate est deja une recherche reelle : elle porte le mot-cle (TYP-7).
      const brief = await deps
        .writeBrief(knowledge, { ...decided, avoid: decided.avoid ?? avoid, realSeed: true })
        .catch(() => null)
      if (!brief || brief.action?.kind !== 'create') continue

      const note = subjectReplacedNote(input.taken, brief.target_keyword)
      const outcome = await deps.replace({
        planId: plan.id,
        slotId: slot.id,
        oldItemId,
        newItem: {
          ...brief,
          scheduled_date: slot.scheduled_date,
          replaced_subjects: [
            ...previous,
            { keyword: input.taken.keyword, reason: takenSubjectReason(input.taken), replaced_at: deps.now().toISOString() },
          ],
        },
        expectedStatus: input.expectedStatus,
        generationId: input.generationId,
        note,
      })

      if (outcome === 'replaced') return { kind: 'replaced', keyword: brief.target_keyword, source: candidate.source, note }
      if (outcome === 'keyword_taken') continue
      return kept(outcome === 'plan_gone' ? 'NO_CYCLE' : 'SLOT_MOVED')
    }

    return kept('NO_BRIEF')
  })
}

/**
 * Le sujet du brief est-il deja pris sur le site ? Sur l'inventaire que le
 * creneau a lu et que la redaction reprendra : aucune autre lecture, aucun
 * appel payant (takenBeforeWriting).
 */
export function subjectTakenBeforeWriting(
  campaign: Campaign,
  brief: PlanItemBrief,
  inventory: SiteInventory,
  ownGenerationId: string | null,
): TakenSubject | null {
  if (!brief.target_keyword) return null
  const city = resolveTargetCity(campaign, brief.target_city || undefined)
  return takenBeforeWriting({
    keyword: brief.target_keyword,
    city,
    cityNames: [...campaignCityNames(campaign), city].filter(Boolean),
    inventory,
    ownGenerationId,
    brand: campaign.business_name,
  })
}

// ─── Interne ────────────────────────────────────────────────────────────────

function kept(reason: KeptReason): ReplacementOutcome {
  return { kind: 'kept', reason }
}

/** Le creneau tel que le plan l'aurait seme sur cette requete : meme jour, meme type, meme commune. */
function seedSlot(campaign: Campaign, slot: ReplacementSlot, keyword: string): PlanSlot {
  return {
    campaign_id: campaign.id,
    scheduled_date: slot.scheduled_date,
    page_type: slot.page_type ?? 'child',
    target_keyword: keyword,
    target_city: slot.target_city ?? '',
    status: 'planned',
  } as PlanSlot
}

/**
 * Une file par campagne, en memoire : le planificateur ne tourne que dans UN
 * processus (CLAUDE.md, la contrainte qui prime sur tout), c'est donc une
 * garantie suffisante. Une erreur ne bloque pas la file.
 */
const campaignQueues = new Map<string, Promise<unknown>>()

function oneAtATime<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = campaignQueues.get(key) ?? Promise.resolve()
  const run = previous.then(task, task)
  const tail = run.then(() => undefined, () => undefined)
  campaignQueues.set(key, tail)
  void tail.then(() => {
    if (campaignQueues.get(key) === tail) campaignQueues.delete(key)
  })
  return run
}
