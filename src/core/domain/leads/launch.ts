// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — a site that is about to open
// docs/cadrage-leads.md § P10
// ─────────────────────────────────────────────────────────────────────────────
//
// Its home says « Bientôt en ligne », or asks Google to stay out of the results.
// There is nothing to correct on a page that waits, and it is not blamed for it:
// what the prospect needs is to be found the day it opens, and the tool their
// trade runs on.
//
// The tool follows the declared activity (NAF), never a guess of a model. A code
// that covers anything (« autres enseignements ») gets the one tool any business has
// a use for; a software house, none.
//
// Pure: no network, no database. The words are in lib/leads/launch-text.ts.

import type { AuditPlace } from './audit'

/** What to build besides the site; one text per id. */
export const TOOL_IDS = ['jobs', 'vehicles', 'shop', 'orders', 'transport', 'training', 'appointments', 'crm'] as const
export type ToolId = (typeof TOOL_IDS)[number]

/** What the home was the day it was read. */
export interface AuditLaunch {
  /** The words it announces the site with, quoted; null when it only hides from Google. */
  announced: string | null
  /** It asks Google not to show it. */
  noindex: boolean
  words: number
  /** Null: whoever writes software is offered none. */
  tool: ToolId | null
}

/** « Autres … » codes: they say nothing of the trade. */
const CATCH_ALL = ['85.59', '96.09', '82.99', '74.90']

const TOOLS: ReadonlyArray<readonly [from: number, to: number, tool: ToolId | null]> = [
  [41, 43, 'jobs'],
  [45, 45, 'vehicles'],
  [46, 47, 'shop'],
  [49, 53, 'transport'],
  [55, 56, 'orders'],
  [62, 63, null],
  [81, 81, 'jobs'],
  [85, 85, 'training'],
  [86, 88, 'appointments'],
  [96, 96, 'appointments'],
]

/** `43.22A` → `jobs`. */
export function toolFor(activity: string | null): ToolId | null {
  if (!activity || CATCH_ALL.some((code) => activity.startsWith(code))) return 'crm'
  const division = Number(activity.slice(0, 2))
  const found = TOOLS.find(([from, to]) => division >= from && division <= to)
  return found ? found[2] : 'crm'
}

export type LaunchStepId = 'profile' | 'pages' | 'reviews' | 'noindex'

/** What to have ready the day the site opens. A business Google already ranks has its profile. */
export function launchSteps(launch: AuditLaunch, place: AuditPlace | null): LaunchStepId[] {
  const steps: Array<[LaunchStepId, boolean]> = [
    ['profile', place?.outcome !== 'ranked' && place?.outcome !== 'unranked'],
    ['pages', true],
    ['reviews', true],
    ['noindex', launch.noindex],
  ]
  return steps.filter(([, needed]) => needed).map(([id]) => id)
}
