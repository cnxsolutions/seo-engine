// ─────────────────────────────────────────────────────────────────────────────
// What a keyword is searched, and what a subject is worth (M4, MOT-7)
// docs/cadrage-mots-cles.md § 3 (MOT), decisions 6 and 14
// ─────────────────────────────────────────────────────────────────────────────
//
// score = volume points × value × chances
//
//   volume   20 points per power of ten of monthly searches. Google gives
//            ranges that grow tenfold: 10 – 100 against 100 – 1 k is one step,
//            not a hundred times more. Read in proportion, « couvreur » (all of
//            France) outweighed « couvreur chalons en champagne » a hundred to
//            one, for a roofer who works in Châlons only (real export, M0);
//   value    what a visit is worth: the intent, Google Ads' top-of-page bid
//            (what advertisers pay for that click), and, for a local campaign,
//            whether the searcher can be in its zone at all;
//   chances  how likely a page is to be seen. Without the SERP of every keyword
//            (decision 10): a search made by tens of thousands is held by large
//            sites, and a site Google already shows at positions 21 to 50
//            starts closer than one it has never shown.
//
// Every part is stored and shown: an operator who disagrees with a score must
// see which figure to disagree with (R8).

import type { KeywordMetrics } from './planner'

export type SearchIntent = 'transactional' | 'local' | 'commercial' | 'informational'

export const SEARCH_INTENTS: readonly SearchIntent[] = ['transactional', 'local', 'commercial', 'informational']

/** Someone who wants it done now is worth more than someone who reads about it. */
export const INTENT_WEIGHT: Readonly<Record<SearchIntent, number>> = {
  transactional: 1,
  local: 1,
  commercial: 0.7,
  informational: 0.4,
}

export type VolumeSource = 'google_ads' | 'search_console'

/** Monthly searches as bounds, and who says so. */
export interface Demand {
  low: number
  high: number
  source: VolumeSource
}

/**
 * How much a keyword is searched, from the best witness.
 *
 * Search Console counts real appearances of the site: 150 impressions a month
 * mean at least 150 searches, whatever Google Ads rounds the keyword to
 * (« agence web sens »). It is also the only measure left when Google Ads
 * refuses a trade (decision 16). Null means nobody measured it, not zero.
 */
export function demandOf(
  metrics: Pick<KeywordMetrics, 'volumeLow' | 'volumeHigh'> | null,
  monthlyImpressions: number | null
): Demand | null {
  const ads: Demand | null =
    metrics && metrics.volumeLow !== null && metrics.volumeHigh !== null
      ? { low: metrics.volumeLow, high: metrics.volumeHigh, source: 'google_ads' }
      : null
  const seen = Math.floor(monthlyImpressions ?? 0)
  const site: Demand | null = seen > 0 ? { low: seen, high: seen, source: 'search_console' } : null
  if (!ads || !site) return ads ?? site
  return representativeVolume(site) > representativeVolume(ads) ? site : ads
}

/**
 * One figure for a range: its geometric middle (10 – 100 reads 32, 100 – 1 k
 * reads 316), because the ranges grow tenfold. An exact figure stays itself.
 */
export function representativeVolume({ low, high }: Pick<Demand, 'low' | 'high'>): number {
  return low === high ? low : Math.round(Math.sqrt(Math.max(low, 1) * high))
}

/** A subject nobody measured still ranks, on its intent and chances, as if it were searched this much. */
const UNMEASURED_VOLUME = 10

/** Past this, a bid says « expensive » and no more. */
const BID_CAP_EUROS = 10

/** For a local campaign, a search made from all over France: few of these people are in the zone. */
const OUT_OF_ZONE_VALUE = 0.35

/** Held by large sites, the more so the more it is searched. */
const CROWDED = [
  { above: 10_000, chances: 0.4 },
  { above: 1_000, chances: 0.7 },
] as const

/** Seen at 21 to 50: a page on the subject starts from there. */
const SEEN_NEARBY_CHANCES = 1.25

export interface ScoreInput {
  demand: Demand | null
  intent: SearchIntent
  /** The main keyword's high top-of-page bid, in euros. */
  bidHigh: number | null
  /** A local campaign whose main keyword names none of its towns. */
  nationwide: boolean
  /** The best position Search Console shows the site at on the subject, if any. */
  sitePosition: number | null
}

export interface ScoreParts {
  /** Monthly searches, one figure; null when nobody measured them. */
  volume: number | null
  intentWeight: number
  bidFactor: number
  zoneFactor: number
  chances: number
  /** What lowered or raised the score, in words. */
  reasons: string[]
}

export interface SubjectScore {
  score: number
  parts: ScoreParts
}

/** Said next to the missing figure already: a screen that shows the volume leaves it out. */
export const UNKNOWN_VOLUME_REASON = 'Volume inconnu : classé sur l’intention seulement.'

export function scoreSubject(input: ScoreInput): SubjectScore {
  const reasons: string[] = []
  const volume = input.demand ? representativeVolume(input.demand) : null
  if (volume === null) reasons.push(UNKNOWN_VOLUME_REASON)

  const intentWeight = INTENT_WEIGHT[input.intent]
  const bidFactor = round2(1 + Math.min(Math.max(input.bidHigh ?? 0, 0), BID_CAP_EUROS) / (2 * BID_CAP_EUROS))
  const zoneFactor = input.nationwide ? OUT_OF_ZONE_VALUE : 1
  if (input.nationwide) reasons.push('Recherche de toute la France : peu de ces personnes sont dans la zone.')

  const crowded = CROWDED.find((level) => (volume ?? 0) > level.above)
  if (crowded) reasons.push('Très recherché : les premières places sont tenues par de grands sites.')
  const seenNearby = input.sitePosition !== null && input.sitePosition > 20 && input.sitePosition <= 50
  if (seenNearby) reasons.push(`Le site apparaît déjà en position ${Math.round(input.sitePosition!)}.`)
  const chances = round2((crowded?.chances ?? 1) * (seenNearby ? SEEN_NEARBY_CHANCES : 1))

  // Search Console gives a floor: seen 4 times is not worth less than never measured.
  const counted = input.demand?.source === 'google_ads' ? volume! : Math.max(volume ?? 0, UNMEASURED_VOLUME)
  const points = 20 * Math.log10(1 + counted)
  return {
    score: Math.round(points * intentWeight * bidFactor * zoneFactor * chances),
    parts: { volume, intentWeight, bidFactor, zoneFactor, chances, reasons },
  }
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}
