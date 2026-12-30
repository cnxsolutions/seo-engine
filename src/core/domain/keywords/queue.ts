// ─────────────────────────────────────────────────────────────────────────────
// The queue of the Keyword Planner searches: whose turn, and when (UX-R3)
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────
//
// One search per pass, a few passes a day, for every campaign together (R9): a
// research waits for days, and an operator who is told « 0 of 4 » for a day
// thinks nothing runs. The queue and the hours are known, so the date is too.
// It is a forecast: a search left without an answer pushes the ones behind it.

import { at, nthPass, parisTime, type ParisTime, type Rhythm } from '@/src/core/domain/schedule/passes'

export { parisTime, type ParisTime }

/**
 * When the tool is asked, in minutes of the Paris day (R9): in the daytime,
 * spread out, and never at the hours of the indexing requests (10:00, 14:00,
 * 17:30), which use the same Chrome. Six since 25/12/2026, three before.
 */
export const PLANNER_PASSES: readonly number[] = [at(8, 20), at(11, 20), at(12, 50), at(15, 20), at(19, 20), at(21, 20)]

/** A pass starts up to 20 minutes late, lasts a few, and the sorting follows within 10. */
const READY_AFTER_MINUTES = 30

/** 0 to 20 minutes late, like the indexing requests: never at the same minute two days running (R9). */
export const PLANNER_RHYTHM: Rhythm = { passes: PLANNER_PASSES, days: 'daily', lateBy: 20 }

/** The nth pass still to come, 1 for the next one. */
export const upcomingPass = (nth: number, now: Date): ParisTime => nthPass(PLANNER_RHYTHM, nth, now)

export interface QueuePlace {
  /** 1 for the research that will be ready first. */
  rank: number
  /** When its subjects are expected; null when its last search is being asked right now. */
  ready: ParisTime | null
}

/**
 * The place of each research, by its id. `pending` holds the searches waiting,
 * in the order the passes take them; a research is ready after the last of its
 * own, and one that waits for none of them only waits for the search under way.
 */
export function queuePlaces(
  researches: ReadonlyArray<{ id: string; run_ids: readonly string[] }>,
  pending: readonly string[],
  now: Date
): Map<string, QueuePlace> {
  const turnOf = new Map(pending.map((id, index) => [id, index + 1]))
  const lastTurn = researches.map(({ id, run_ids }) => ({ id, turn: Math.max(0, ...run_ids.map((run) => turnOf.get(run) ?? 0)) }))
  return new Map(
    lastTurn.map(({ id, turn }) => {
      const pass = turn > 0 ? upcomingPass(turn, now) : null
      return [id, {
        rank: 1 + lastTurn.filter((other) => other.turn < turn).length,
        ready: pass && { day: pass.day, minutes: pass.minutes + READY_AFTER_MINUTES },
      }]
    })
  )
}
