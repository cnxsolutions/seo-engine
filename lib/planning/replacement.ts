// ─────────────────────────────────────────────────────────────────────────────
// Sujet de remplacement, le service (L13, M5)
// SEO Engine - Planning
// ─────────────────────────────────────────────────────────────────────────────
//
// Le creneau dont le sujet est deja pris (replacement-subject.ts) recoit le
// sujet valide suivant de la campagne (subject-queue.ts), avec un brief ecrit
// par LA MEME fonction que ceux du plan (writePlanBriefs), contre la meme
// connaissance du site plus les briefs du cycle en cours ; puis
// replace_slot_subject (032, 047) le pose dans le plan et le creneau ensemble.
// Le passage suivant du planificateur ecrit la page.
//
// Le sujet abandonne quitte la file : la page qui le porte est notee sur lui.
//
// Rien ici ne perd une page : la page refusee reste stockee, et toute sortie
// qui n'est pas « remplace » laisse le creneau tel qu'il etait. C'est
// l'appelant (lib/scheduler/cron.ts) qui dit ce qu'il devient.

import { getRunningPlan, type RunningPlan } from '@/lib/keyword-requests/repository'
import { campaignCityNames, resolveTargetCity } from '@/lib/geo/scope'
import { coverSubject, plannableSubjects } from '@/lib/keywords/campaign-store'
import {
  loadPlanningKnowledge,
  pageOfSubject,
  planningReader,
  withCycleBriefs,
  writePlanBriefs,
  type PlannedPage,
  type PlanningKnowledge,
} from '@/lib/planning/brief-plan'
import { chooseSubjects, type PlannableSubject } from '@/lib/planning/subject-queue'
import {
  replaceSlotSubject,
  type ReplaceSlotSubjectOutcome,
  type ReplaceSlotSubjectParams,
} from '@/lib/scheduler/editorial'
import type { Campaign, EditorialSlot, PlanItemBrief } from '@/lib/types'
import type { SiteInventory } from '@/src/core/domain/existing/inventory'
import {
  MAX_SUBJECT_REPLACEMENTS,
  subjectReplacedNote,
  takenBeforeWriting,
  takenSubjectReason,
  type TakenSubject,
} from './replacement-subject'

/** Les briefs payes au plus pour un remplacement : un par sujet essaye. */
export const MAX_BRIEFS_PER_REPLACEMENT = 2

/** Pourquoi le creneau garde son sujet — ce que disent le journal et le creneau saute. */
export type KeptReason =
  | 'NO_CYCLE'
  | 'CLIENT_REQUEST'
  | 'CAP_REACHED'
  | 'NO_SUBJECT'
  | 'NO_BRIEF'
  | 'SLOT_MOVED'

export type ReplacementOutcome =
  | { kind: 'replaced'; keyword: string; note: string }
  | { kind: 'kept'; reason: KeptReason }

export const KEPT_REASON_LABELS: Readonly<Record<KeptReason, string>> = {
  NO_CYCLE: 'aucun cycle ne tourne sur cette campagne',
  CLIENT_REQUEST: "le sujet est celui d'une demande du client, il ne se remplace pas sans lui",
  CAP_REACHED: `ce jour a déjà changé ${MAX_SUBJECT_REPLACEMENTS} fois de sujet`,
  NO_SUBJECT: 'plus aucun sujet validé n’est libre',
  NO_BRIEF: "le brief d'un autre sujet n'a pas pu être écrit",
  SLOT_MOVED: 'le créneau a été repris entre-temps',
}

/** Le creneau tel que le planificateur le lit. */
export type ReplacementSlot = Pick<EditorialSlot, 'id' | 'plan_item_id' | 'scheduled_date' | 'subject_id'>

/** Ce que le remplacement lit et ecrit dehors : injectable pour les tests. */
export interface ReplacementDeps {
  getPlan(planId: string): Promise<RunningPlan | null>
  /** La file validee, sans les sujets des creneaux deja poses. */
  loadQueue(campaignId: string): Promise<PlannableSubject[]>
  loadKnowledge(campaign: Campaign): Promise<PlanningKnowledge>
  writeBrief(knowledge: PlanningKnowledge, page: PlannedPage): Promise<PlanItemBrief | null>
  replace(params: ReplaceSlotSubjectParams): Promise<ReplaceSlotSubjectOutcome>
  cover(campaignId: string, subjectId: string, path: string | null, evidence: readonly string[]): Promise<unknown>
  now(): Date
}

export const defaultReplacementDeps: ReplacementDeps = {
  getPlan: getRunningPlan,
  loadQueue: (campaignId) => plannableSubjects(campaignId, { atCycleStart: false }),
  loadKnowledge: (campaign) => loadPlanningKnowledge(campaign),
  writeBrief: async (knowledge, page) => (await writePlanBriefs(knowledge, [page]))[0] ?? null,
  replace: replaceSlotSubject,
  cover: coverSubject,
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
 * passage liraient la meme file et choisiraient le meme sujet. Le second
 * attend que le premier ait ecrit, puis relit le plan et la file.
 */
export async function replaceTakenSubject(
  input: ReplaceTakenSubjectInput,
  deps: ReplacementDeps = defaultReplacementDeps,
): Promise<ReplacementOutcome> {
  const { campaign, slot, refusedBrief, taken } = input
  if (refusedBrief?.client_request_id) return kept('CLIENT_REQUEST')

  const reason = takenSubjectReason(taken)
  if (slot.subject_id) await deps.cover(campaign.id, slot.subject_id, taken.pages[0] ?? null, [reason])

  const planId = campaign.current_cycle_id
  const oldItemId = slot.plan_item_id
  if (!planId || !oldItemId) return kept('NO_CYCLE')

  const previous = refusedBrief?.replaced_subjects ?? []
  if (previous.length >= MAX_SUBJECT_REPLACEMENTS) return kept('CAP_REACHED')

  return oneAtATime(campaign.id, async () => {
    const plan = await deps.getPlan(planId)
    if (!plan) return kept('NO_CYCLE')
    // La file d'abord : vide, elle evite de lire tout le site.
    const queue = await deps.loadQueue(campaign.id)
    if (!queue.some((subject) => subject.validated)) return kept('NO_SUBJECT')

    const knowledge = withCycleBriefs(await deps.loadKnowledge(campaign), plan.items)
    const { chosen, covered } = chooseSubjects({
      queue,
      count: MAX_BRIEFS_PER_REPLACEMENT,
      taken: [...knowledge.takenKeywords, taken.keyword, ...previous.map((subject) => subject.keyword)],
      reader: planningReader(knowledge),
    })
    for (const { subject, path, evidence } of covered) await deps.cover(campaign.id, subject.id, path, evidence)
    if (chosen.length === 0) return kept('NO_SUBJECT')

    for (const subject of chosen) {
      // Un modele injoignable laisse le creneau tel qu'il etait : c'est un
      // sujet de moins essaye, pas une panne du planificateur.
      const brief = await deps.writeBrief(knowledge, pageOfSubject(knowledge, slot.scheduled_date, subject)).catch(() => null)
      if (!brief || brief.action?.kind !== 'create') continue

      const note = subjectReplacedNote(taken, brief.target_keyword)
      const outcome = await deps.replace({
        planId: plan.id,
        slotId: slot.id,
        oldItemId,
        newItem: {
          ...brief,
          replaced_subjects: [...previous, { keyword: taken.keyword, reason, replaced_at: deps.now().toISOString() }],
        },
        expectedStatus: input.expectedStatus,
        generationId: input.generationId,
        note,
      })

      if (outcome === 'replaced') return { kind: 'replaced', keyword: brief.target_keyword, note }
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
