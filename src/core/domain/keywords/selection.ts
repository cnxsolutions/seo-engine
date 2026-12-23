// ─────────────────────────────────────────────────────────────────────────────
// Which keywords of a research are worth a look (M4, MOT-5)
// docs/cadrage-mots-cles.md § 3 (MOT), decision 6, R3
// ─────────────────────────────────────────────────────────────────────────────
//
// A broad seed brings back 1 600 ideas. Before the model groups them, rules do
// what no judgement is needed for:
//
//   1. drop, each with its reason: a keyword another campaign of the site
//      already holds (R3), one the offer sheet excludes, one Google says too
//      little searched — unless it is « trade + town » for a local campaign, which
//      Google rounds to 0 – 10 and which calls, or a client's request;
//   2. fold the rewordings of one search into a family: « prix nettoyage
//      toiture », « nettoyage toiture prix », « prix d'un nettoyage de
//      toiture » took three of the model's places (real export, M0);
//   3. rank: the campaign's own words and its towns before the trade in
//      general, then by searches; keep MAX_FAMILIES, set the rest aside.

import { contentTokens } from '../text/text-utils'
import { normalizeKeyword, type KeywordMetrics } from './planner'
import { demandOf, representativeVolume, type Demand } from './score'
import type { KeywordOrigin } from './seeds'
import { readTowns, type Town } from './towns'

export type DiscardReason =
  | 'volume'
  | 'exclu'
  | 'autre-campagne'
  | 'hors-offre'
  | 'marque'
  | 'langue'
  | 'hors-zone'
  | 'vague'
  | 'non-classe'
  | 'plafond'
  | 'operateur'

/** The reasons the model may give; the others are the rules' or the operator's. */
export const MODEL_DISCARD_REASONS = ['hors-offre', 'marque', 'langue', 'hors-zone', 'vague', 'exclu'] as const satisfies readonly DiscardReason[]

export const DISCARD_LABELS: Readonly<Record<DiscardReason, string>> = {
  volume: 'Trop peu de recherches',
  exclu: 'Hors de ce que fait l’entreprise (fiche offre)',
  'autre-campagne': 'Déjà suivi par une autre campagne du site',
  'hors-offre': 'Sans rapport avec l’offre',
  marque: 'Nom d’une marque ou d’un concurrent',
  langue: 'Autre langue que le français',
  'hors-zone': 'Ville ou région hors de la zone',
  vague: 'Trop vague pour une page',
  'non-classe': 'Non classé par l’IA',
  plafond: 'Moins prometteur que les mots-clés étudiés',
  operateur: 'Écarté à la main',
}

/** Decision 6: below this, a page is written for nobody. */
export const MIN_MONTHLY_SEARCHES = 20

/** What one model call can group without losing the thread. */
export const MAX_FAMILIES = 300

export interface Candidate {
  keyword: string
  normalized: string
  origin: KeywordOrigin
  metrics: KeywordMetrics | null
  /** Search Console impressions of the site on it, per month. */
  monthlyImpressions: number | null
}

/** One search and its rewordings, the most searched first. */
export interface Family {
  lead: Candidate
  members: Candidate[]
}

export interface Discarded {
  candidate: Candidate
  reason: DiscardReason
  detail: string | null
}

export interface SelectionInput {
  candidates: readonly Candidate[]
  /** « Ce que l'entreprise ne fait pas », from the validated offer sheet. */
  exclusions: readonly string[]
  /** familyKey of a keyword another campaign of the site holds → that campaign's name. */
  ownedElsewhere: ReadonlyMap<string, string>
  towns: readonly Town[]
  local: boolean
  /** Does this keyword (normalised) use a word of the trade? */
  aboutTrade: (normalized: string) => boolean
}

export interface Selection {
  kept: Family[]
  discarded: Discarded[]
}

/** At equal searches, whose wording names the subject. A service of the sheet comes last: a label, not a search. */
const ORIGIN_RANK: Readonly<Record<KeywordOrigin, number>> = {
  request: 0,
  seed: 1,
  search_console: 2,
  suggestion: 3,
  google_ads: 4,
  offer: 5,
}

export function candidateDemand(candidate: Candidate): Demand | null {
  return demandOf(candidate.metrics, candidate.monthlyImpressions)
}

/** One or two letters that say nothing. The others do: « permis b » is not « permis c », « réparation tv » not « réparation pc ». */
const SHORT_STOPWORDS: ReadonlySet<string> = new Set(
  'a ai au ce d de du en es et eu il j je l la le m ma me n ne ni on ou qu s sa se si t ta te tu un va vu y'.split(' ')
)

/** The short words a keyword cannot lose without becoming another search, sorted. */
export function shortWordsOf(keyword: string): string[] {
  const words = normalizeKeyword(keyword).split(' ').filter((word) => word.length > 0 && word.length <= 2)
  return [...new Set(words)].filter((word) => !SHORT_STOPWORDS.has(word)).sort()
}

/** « The same search, reworded »: the topical words, whatever their order, plus the towns by their full names. */
export function familyKey(keyword: string, towns: readonly Town[]): string {
  const { towns: named, rest } = readTowns(keyword, towns)
  const words = [...new Set([...contentTokens(rest).map(singular), ...shortWordsOf(rest)])].sort()
  return `${words.join(' ') || rest}|${named.join('+')}`
}

/** The most searched first; at equal searches, the campaign's own words, then the shortest wording. */
export function byDemand(a: Candidate, b: Candidate): number {
  return (
    volumeOf(b) - volumeOf(a) ||
    ORIGIN_RANK[a.origin] - ORIGIN_RANK[b.origin] ||
    a.keyword.length - b.keyword.length ||
    a.normalized.localeCompare(b.normalized)
  )
}

export function preselect(input: SelectionInput): Selection {
  // A sentence in the sheet (« Pas encore d'envoi de SMS ni d'import… ») matches no search: the model reads it instead.
  const exclusions = input.exclusions.map(normalizeKeyword).filter((phrase) => phrase.length >= 3 && phrase.split(' ').length <= 4)
  const families = new Map<string, Candidate[]>()
  const discarded: Discarded[] = []

  for (const candidate of input.candidates) {
    const key = familyKey(candidate.normalized, input.towns)
    const owner = input.ownedElsewhere.get(key)
    if (owner) {
      discarded.push({ candidate, reason: 'autre-campagne', detail: owner })
      continue
    }
    const excluded = exclusions.find((phrase) => ` ${candidate.normalized} `.includes(` ${phrase} `))
    if (excluded) {
      discarded.push({ candidate, reason: 'exclu', detail: excluded })
      continue
    }
    if (!enoughSearches(candidate, input)) {
      discarded.push({ candidate, reason: 'volume', detail: null })
      continue
    }
    families.set(key, [...(families.get(key) ?? []), candidate])
  }

  const ranked = [...families.values()]
    .map((members) => {
      const sorted = [...members].sort(byDemand)
      return { family: { lead: sorted[0], members: sorted }, tier: tierOf(sorted, input) }
    })
    .sort((a, b) => a.tier - b.tier || byDemand(a.family.lead, b.family.lead))
    .map(({ family }) => family)

  for (const family of ranked.slice(MAX_FAMILIES)) {
    for (const candidate of family.members) discarded.push({ candidate, reason: 'plafond', detail: null })
  }
  return { kept: ranked.slice(0, MAX_FAMILIES), discarded }
}

/**
 * Decision 6, read from Google Ads' figures only: Search Console counts the
 * site's own appearances, a floor. « logiciel mosquée », shown 6 times a month
 * to a site that ranks badly, may be searched 500 times.
 */
function enoughSearches(candidate: Candidate, input: SelectionInput): boolean {
  // A client's words are measured, never dropped for their figure (PLAN-7).
  if (candidate.origin === 'request') return true
  const demand = candidateDemand(candidate)
  if (demand && demand.high >= MIN_MONTHLY_SEARCHES) return true

  const measured = candidate.metrics !== null && candidate.metrics.volumeHigh !== null
  if (measured) {
    return input.local && input.aboutTrade(candidate.normalized) && readTowns(candidate.normalized, input.towns).towns.length > 0
  }
  // No figure is not zero for words someone typed or chose. It is for an idea
  // of Google's, and for a service of the sheet: « Espace familles » is a label
  // that nothing shows anyone ever searched.
  return candidate.origin !== 'google_ads' && candidate.origin !== 'offer'
}

function tierOf(members: readonly Candidate[], input: SelectionInput): number {
  if (members.some((member) => member.origin !== 'google_ads')) return 0
  if (input.local && readTowns(members[0].normalized, input.towns).towns.length > 0) return 1
  return input.aboutTrade(members[0].normalized) ? 2 : 3
}

function volumeOf(candidate: Candidate): number {
  const demand = candidateDemand(candidate)
  return demand ? representativeVolume(demand) : -1
}

function singular(token: string): string {
  return token.length > 3 ? token.replace(/[sx]$/, '') : token
}
