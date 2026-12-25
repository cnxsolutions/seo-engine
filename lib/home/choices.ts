// ─────────────────────────────────────────────────────────────────────────────
// The operator's choices on the « Sujets » screen, before the server is read
// again (U3)
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────
//
// A choice shows at once: everything the screen says of the campaign follows
// it, from the same functions as the home page. What the engine did since — a
// page planned, published — always wins over a choice made before.

import type { StoredSubject, SubjectDecision } from '@/lib/keywords/campaign-store'
import { isDecidable } from '@/lib/keywords/labels'
import { keywordTokens } from '@/src/core/domain/text/text-utils'
import type { HomeCampaign } from './state'

/** The campaign to show: the one asked for, or where a choice waits, an active one first. */
export function pickCampaign(campaigns: readonly HomeCampaign[], wanted: string | undefined): HomeCampaign | undefined {
  const undecided = campaigns.filter(({ subjects }) => subjects.proposed > 0)
  const isActive = ({ active }: HomeCampaign) => active
  return campaigns.find(({ id }) => id === wanted) ?? undecided.find(isActive) ?? undecided[0] ?? campaigns.find(isActive) ?? campaigns[0]
}

export type Decisions = ReadonlyMap<string, SubjectDecision>

export const withDecisions = (subjects: readonly StoredSubject[], decisions: Decisions): StoredSubject[] =>
  subjects.map((subject) => {
    const decision = decisions.get(subject.id)
    return decision && isDecidable(subject) ? { ...subject, status: decision } : subject
  })

export interface SubjectGroups {
  /** Waiting for a choice, or chosen and without a page. */
  open: StoredSubject[]
  covered: StoredSubject[]
  published: StoredSubject[]
  refused: StoredSubject[]
}

/** `decided` during this visit: a refusal keeps its row until the screen is left, so that a wrong click is undone where it was made. */
export function groupSubjects(subjects: readonly StoredSubject[], decided: Decisions): SubjectGroups {
  const groups: SubjectGroups = { open: [], covered: [], published: [], refused: [] }
  for (const subject of subjects) {
    if (subject.status === 'proposed' || subject.status === 'validated') groups.open.push(subject)
    else if (subject.status === 'discarded') (decided.has(subject.id) ? groups.open : groups.refused).push(subject)
    else if (subject.status === 'covered') groups.covered.push(subject)
    else if (subject.status === 'published') groups.published.push(subject)
  }
  return groups
}

/** The campaign as the choices leave it. */
export function countAgain(campaign: HomeCampaign, subjects: readonly StoredSubject[]): HomeCampaign {
  const count = (status: StoredSubject['status']) => subjects.filter((subject) => subject.status === status).length
  const planned = count('planned')
  return {
    ...campaign,
    subjects: { proposed: count('proposed'), validated: count('validated') + planned, planned, published: count('published') },
  }
}

/** A chosen subject without a page ranks before one that has its page planned. */
export function outranksThePlan(subjects: readonly StoredSubject[]): boolean {
  const scores = (status: StoredSubject['status']) => subjects.filter((subject) => subject.status === status).map(({ score }) => score)
  return Math.max(...scores('validated')) > Math.min(...scores('planned'))
}

/** The subjects one page could answer with this one: those that share the most words with it, then the best. */
export function closestFirst(target: StoredSubject, others: readonly StoredSubject[]): StoredSubject[] {
  const words = new Set(keywordTokens(target.main_keyword))
  const shared = ({ main_keyword: keyword }: StoredSubject) => keywordTokens(keyword).filter((word) => words.has(word)).length
  return others
    .filter(({ id }) => id !== target.id)
    .map((subject) => ({ subject, shared: shared(subject) }))
    .sort((a, b) => b.shared - a.shared || b.subject.score - a.subject.score)
    .map(({ subject }) => subject)
}
