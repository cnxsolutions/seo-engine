// ─────────────────────────────────────────────────────────────────────────────
// From the model's groups to the campaign's subjects (M4, MOT-4 to MOT-7)
// SEO Engine - Pure: what the code guarantees, whatever the model grouped.
// ─────────────────────────────────────────────────────────────────────────────
//
// A subject is one page (R1). The model says which searches go together; the
// code holds the shape:
//
//   1. two towns are never one subject: « couvreur reims » leaves the group of
//      « couvreur chalons » for its own;
//   2. two groups whose main keywords are the same search are one subject, and
//      for a local campaign the search without a town joins the same search in
//      its main town: one roofer, one page « couvreur ». One search in common
//      is enough there: « démousser toit » and « nettoyage toiture châlons »
//      both hold « démoussage toiture », the same page of the same roofer;
//   3. what the operator decided stands: a group that holds a keyword of a
//      decided subject IS that subject, under the name it was decided with. A
//      subject discarded by hand does not come back reworded;
//   4. the main keyword is the most searched, a town first for a local
//      campaign, and the subject's volume is the main's kind only: the France-
//      wide searches of « couvreur » are not credited to the page of Châlons.
//      The highest volume, never the sum: Google gives one figure to all the
//      wordings of a search.
//
// Then coverage (R4) and the score, each with its evidence.

import type { QueryPageStat } from '@/lib/google/performance'
import type { SiteInventory } from '@/src/core/domain/existing/inventory'
import type { Competition } from '@/src/core/domain/keywords/planner'
import { scoreSubject, type ScoreParts, type SearchIntent, type VolumeSource } from '@/src/core/domain/keywords/score'
import { byDemand, candidateDemand, familyKey, type Candidate, type Discarded, type DiscardReason, type Selection } from '@/src/core/domain/keywords/selection'
import type { KeywordOrigin } from '@/src/core/domain/keywords/seeds'
import { readTowns, type Town } from '@/src/core/domain/keywords/towns'
import { coverageReader, searchMatcher, type Coverage } from './coverage'
import type { Grouping, RawGroup } from './grouping'

/** A subject the operator validated, discarded or made by merging, or that already became a page. */
export interface DecidedSubject {
  mainKeyword: string
  /** Normalised main keyword: the subject's identity in the campaign. */
  key: string
  /** Every keyword it holds, normalised, the main one included. */
  keywords: readonly string[]
}

export interface SubjectContext {
  towns: readonly Town[]
  local: boolean
  decided: readonly DecidedSubject[]
  inventory: SiteInventory
  stats: readonly QueryPageStat[]
  brand: string
}

export interface SubjectPayload {
  key: string
  main_keyword: string
  intent: SearchIntent
  parent_key: string | null
  volume_low: number | null
  volume_high: number | null
  volume_source: VolumeSource | null
  competition: Competition | null
  bid_high: number | null
  score: number
  score_parts: ScoreParts
  status: 'proposed' | 'covered'
  covered_by: string | null
  coverage_evidence: string[]
}

export interface KeywordPayload {
  keyword: string
  keyword_normalized: string
  origin: KeywordOrigin
  subject_key: string | null
  status: 'kept' | 'covered' | 'discarded'
  reason: DiscardReason | null
  detail: string | null
  volume_low: number | null
  volume_high: number | null
  volume_source: VolumeSource | null
}

export interface ResearchSummary {
  /** Keywords found, all sources together. */
  found: number
  /** Searches given to the model, their rewordings folded. */
  studied: number
  /** How many were set aside, per reason. */
  discarded: Partial<Record<DiscardReason, number>>
}

/** What `keyword_store_research` (migration 044) writes in one transaction. */
export interface ResearchPayload {
  subjects: SubjectPayload[]
  keywords: KeywordPayload[]
  summary: ResearchSummary
}

interface Draft {
  /** Sorted, the main one first. */
  members: Candidate[]
  /** Full names of the towns its keywords name, all the same. */
  town: string
  intent: SearchIntent
  /** Where it came from: what its children point to. */
  sources: Set<RawGroup>
  decided: DecidedSubject | null
}

export function buildSubjects(selection: Selection, grouping: Grouping, context: SubjectContext): ResearchPayload {
  const drafts = shapeDrafts(grouping.groups, context)
  const key = (draft: Draft) => draft.decided?.key ?? draft.members[0].normalized
  const draftOf = new Map<RawGroup, Draft>()
  for (const draft of drafts) for (const source of draft.sources) if (!draftOf.has(source)) draftOf.set(source, draft)

  const parentKeys = new Map<string, string>()
  for (const draft of drafts) {
    for (const source of draft.sources) {
      const parent = source.parent ? draftOf.get(source.parent) : undefined
      if (parent && parent !== draft) parentKeys.set(key(draft), key(parent))
    }
  }
  // One level only: a subject under a subject under a third hangs from none (TYP-6).
  const parentKeyOf = (own: string): string | null => {
    const parent = parentKeys.get(own)
    return parent && !parentKeys.has(parent) ? parent : null
  }

  const coverageOf = coverageReader(context)
  const subjects: SubjectPayload[] = []
  const keywords: KeywordPayload[] = []
  for (const draft of drafts) {
    const coverage = coverageOf({ main: mainKeywordOf(draft), variants: draft.members.map((member) => member.keyword) })
    const { subject, status } = describe(draft, key(draft), parentKeyOf(key(draft)), coverage, context)
    subjects.push(subject)
    for (const member of draft.members) keywords.push(keywordPayload(member, { subject_key: subject.key, status, reason: null, detail: null }))
  }

  const discarded: Discarded[] = [
    ...selection.discarded,
    ...grouping.discarded.flatMap(({ family, reason }) => family.members.map((candidate) => ({ candidate, reason, detail: null }))),
  ]
  const counts: ResearchSummary['discarded'] = {}
  for (const { candidate, reason, detail } of discarded) {
    counts[reason] = (counts[reason] ?? 0) + 1
    // Too little searched, or set aside by the cap: a count says enough, a thousand rows a month would not say more.
    if (reason === 'volume' || reason === 'plafond') continue
    keywords.push(keywordPayload(candidate, { subject_key: null, status: 'discarded', reason, detail }))
  }

  return {
    subjects,
    keywords,
    summary: {
      found: selection.discarded.length + selection.kept.reduce((sum, family) => sum + family.members.length, 0),
      studied: selection.kept.length,
      discarded: counts,
    },
  }
}

// ─── The shape ───────────────────────────────────────────────────────────────

function shapeDrafts(groups: readonly RawGroup[], context: SubjectContext): Draft[] {
  const equivalent = searchMatcher(context.towns)
  const sameSearch = (a: Draft, b: Draft) => equivalent(a.members[0].keyword, b.members[0].keyword)
  let drafts = groups.flatMap((group) => splitByTown(group, context))

  drafts = mergeWhere(drafts, context.towns, (a, b) => a.town === b.town && sameSearch(a, b))

  if (context.local) {
    const mainTown = context.towns[0]?.name ?? ''
    for (const nationwide of drafts.filter((draft) => !draft.town)) {
      const twins = drafts.filter((draft) => draft.town && sameSearch(draft, nationwide))
      const twin =
        twins.find((draft) => draft.town === mainTown) ??
        twins.sort((a, b) => byDemand(a.members[0], b.members[0]))[0] ??
        drafts.find((draft) => draft.town === mainTown && shareASearch(draft, nationwide, context.towns))
      if (!twin) continue
      absorb(twin, nationwide, context.towns)
      drafts = drafts.filter((draft) => draft !== nationwide)
    }
  }

  for (const draft of drafts) draft.decided = decidedFor(draft, context.decided)
  return mergeWhere(drafts, context.towns, (a, b) => a.decided !== null && a.decided === b.decided)
}

/** The same words searched with the town and without it. */
function shareASearch(inTown: Draft, nationwide: Draft, towns: readonly Town[]): boolean {
  const topic = (member: Candidate) => familyKey(readTowns(member.normalized, towns).rest, [])
  const searched = new Set(inTown.members.map(topic))
  return nationwide.members.some((member) => searched.has(topic(member)))
}

/** One draft per town named; the keywords that name none stay with the largest, or stand alone. */
function splitByTown(group: RawGroup, context: SubjectContext): Draft[] {
  const byTown = new Map<string, Candidate[]>()
  for (const member of group.families.flatMap((family) => family.members)) {
    const town = readTowns(member.normalized, context.towns).towns.join('+')
    byTown.set(town, [...(byTown.get(town) ?? []), member])
  }
  const drafts = [...byTown].map(([town, members]): Draft => ({
    members: members.sort(byDemand),
    town,
    intent: group.intent,
    sources: new Set([group]),
    decided: null,
  }))
  const bare = drafts.find((draft) => !draft.town)
  const inTowns = drafts.filter((draft) => draft.town)
  if (!bare || inTowns.length === 0 || !context.local) return drafts

  const host = inTowns.find((draft) => draft.town === context.towns[0]?.name) ?? inTowns.sort((a, b) => byDemand(a.members[0], b.members[0]))[0]
  absorb(host, bare, context.towns)
  return inTowns
}

/** `host` takes the keywords of `guest`: its own kind first — the same town — then by searches. */
function absorb(host: Draft, guest: Draft, towns: readonly Town[]): void {
  const foreign = new Map(
    [...host.members, ...guest.members].map((member) => [member, Number(readTowns(member.normalized, towns).towns.join('+') !== host.town)])
  )
  host.members = [...foreign.keys()].sort((a, b) => foreign.get(a)! - foreign.get(b)! || byDemand(a, b))
  for (const source of guest.sources) host.sources.add(source)
}

function mergeWhere(drafts: readonly Draft[], towns: readonly Town[], same: (a: Draft, b: Draft) => boolean): Draft[] {
  const kept: Draft[] = []
  for (const draft of drafts) {
    const twin = kept.find((other) => same(other, draft))
    if (twin) absorb(twin, draft, towns)
    else kept.push(draft)
  }
  return kept
}

function decidedFor(draft: Draft, decided: readonly DecidedSubject[]): DecidedSubject | null {
  // The main keyword speaks first, then the others in order.
  for (const member of draft.members) {
    const found = decided.find((subject) => subject.keywords.includes(member.normalized))
    if (found) return found
  }
  return null
}

// ─── The subject, measured ───────────────────────────────────────────────────

/** The most searched, or the name the subject was decided with. */
const mainKeywordOf = (draft: Draft): string => draft.decided?.mainKeyword ?? draft.members[0].keyword

function describe(draft: Draft, key: string, parentKey: string | null, coverage: Coverage, context: SubjectContext) {
  // Members of the main's kind come first (absorb): the most searched of them measures the subject.
  const measured = draft.members[0]
  const demand = candidateDemand(measured)
  const { score, parts } = scoreSubject({
    demand,
    intent: draft.intent,
    bidHigh: measured.metrics?.bidHigh ?? null,
    nationwide: context.local && !draft.town,
    sitePosition: coverage.sitePosition,
  })
  const status = coverage.coveredBy ? ('covered' as const) : ('proposed' as const)
  const subject: SubjectPayload = {
    key,
    main_keyword: mainKeywordOf(draft),
    intent: draft.intent,
    parent_key: parentKey,
    volume_low: demand?.low ?? null,
    volume_high: demand?.high ?? null,
    volume_source: demand?.source ?? null,
    competition: measured.metrics?.competition ?? null,
    bid_high: measured.metrics?.bidHigh ?? null,
    score,
    score_parts: parts,
    status,
    covered_by: coverage.coveredBy,
    coverage_evidence: coverage.evidence,
  }
  return { subject, status: coverage.coveredBy ? ('covered' as const) : ('kept' as const) }
}

function keywordPayload(
  candidate: Candidate,
  fate: Pick<KeywordPayload, 'subject_key' | 'status' | 'reason' | 'detail'>
): KeywordPayload {
  const demand = candidateDemand(candidate)
  return {
    keyword: candidate.keyword,
    keyword_normalized: candidate.normalized,
    origin: candidate.origin,
    ...fate,
    volume_low: demand?.low ?? null,
    volume_high: demand?.high ?? null,
    volume_source: demand?.source ?? null,
  }
}
