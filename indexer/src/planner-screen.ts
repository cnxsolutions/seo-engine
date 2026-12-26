// ─────────────────────────────────────────────────────────────────────────────
// What the Keyword Planner's screens say — pure (M3, ADS-1, ADS-4)
// SEO Engine indexer - The labels the driver looks for, and what an answer means.
// ─────────────────────────────────────────────────────────────────────────────
//
// The screen follows the Google account's language: every label reads French
// and English. The French ones are those seen in the M0 trial (22/12/2026):
// « Trouver de nouveaux mots clés », « Obtenir des résultats », « … idées de
// mots clés disponibles », the « file_download » button and its « .csv » entry.

import type { KeywordIdea } from './planner-export.ts'

/** The contract with the engine (src/core/domain/keywords/planner.ts). */
export type PlannerOutcome = 'ok' | 'login_required' | 'challenge' | 'failed'

export const PLANNER_OUTCOMES: readonly PlannerOutcome[] = ['ok', 'login_required', 'challenge', 'failed']

export interface PlannerAnswer {
  outcome: PlannerOutcome
  /** What Google showed or why the driver stopped, shortened: for the engine's logs and screen. */
  detail: string | null
  /** 'ranges' while the account runs no campaign (export « 50 » = 10 – 100). */
  mode: 'ranges' | 'exact' | null
  /** The seeds first, as Google lists them, then its ideas. Empty unless `ok`. */
  ideas: KeywordIdea[]
}

/** Google's tool takes 10 seed keywords at most (ADS-1). */
export const MAX_SEEDS = 10
export const MAX_SEED_LENGTH = 80

export const PLANNER_HOME = 'https://ads.google.com/aw/keywordplanner/home'

export const DISCOVER_BUTTON = /^\s*(trouver de nouveaux mots[- ]cl[ée]s|discover new keywords)\s*$/i
/** The seed box's placeholder: « Essayez « livraison de fleurs »… », « Try "meal delivery"… ». */
export const SEED_BOX_PLACEHOLDER = /essayez|try\b/i
export const GET_RESULTS_BUTTON = /^\s*(obtenir des r[ée]sultats|get results)\s*$/i
/**
 * « 1 651 idées de mots clés disponibles »; or, as soon as Google's own filter hides
 * one of them, « Nombre d'idées de mots clés affichées : 348 sur 349 ».
 */
export const RESULTS_READY =
  /id[ée]es de mots[- ]cl[ée]s (disponibles|affich[ée]es\s*:\s*[1-9])|keyword ideas available|showing [1-9][\d,.\s]* of [\d,.\s]+keyword ideas/i
/** A sensitive category (religion, health…), or seeds Google does not know: no idea at all. */
export const NO_IDEAS = /aucune id[ée]e de mot|no keyword ideas|aucun r[ée]sultat|no results/i
export const DOWNLOAD_BUTTON = /^\s*file_download\s*$/
export const CSV_ITEM = /^\s*\.csv\s*$/i
/** The location button of the results page: France, and nothing else (ADS-7). */
export const FRANCE_ONLY = /^\s*(location_on\s*)?france\s*$/i

/**
 * Seeds the engine may send: 1 to 10 keywords, each a short line of text.
 * Anything else is refused before Chrome opens.
 */
export function isSeedList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= MAX_SEEDS &&
    value.every(
      (seed) =>
        typeof seed === 'string' &&
        seed.trim().length >= 1 &&
        seed.length <= MAX_SEED_LENGTH &&
        !/[\u0000-\u001f\u007f]/.test(seed)
    )
  )
}

/**
 * Volumes are read on France, the local through the keyword itself (« couvreur
 * troyes »): a town as the zone flattens everything to 0 – 10 (M0). The driver
 * does not change the zone — that dialog needed clicks by coordinates in the
 * trial —, it checks it: anything but France alone stops the run, with the fix.
 */
export function zoneIsFrance(locationLabels: readonly string[]): boolean {
  return locationLabels.some((label) => FRANCE_ONLY.test(label))
}

export const WRONG_ZONE_DETAIL =
  "La zone du planificateur n'est pas « France » seule : la remettre une fois à la main (Lieu → France), Google la garde ensuite."

export function failed(detail: string): PlannerAnswer {
  return { outcome: 'failed', detail, mode: null, ideas: [] }
}
