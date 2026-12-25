// ─────────────────────────────────────────────────────────────────────────────
// The queue of the Keyword Planner searches: whose turn, and when (UX-R3)
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────
//
// One search per pass, a few passes a day, for every campaign together (R9): a
// research waits for days, and an operator who is told « 0 of 4 » for a day
// thinks nothing runs. The queue and the hours are known, so the date is too.
// It is a forecast: a search left without an answer pushes the ones behind it.

/** A moment of the Paris calendar: the scheduler's clock and the operator's. */
export interface ParisTime {
  /** « 2026-12-25 » */
  day: string
  /** Minutes since midnight. */
  minutes: number
}

const at = (hour: number, minute: number) => hour * 60 + minute

/**
 * When the tool is asked, in minutes of the Paris day (R9): in the daytime,
 * spread out, and never at the hours of the indexing requests (10:00, 14:00,
 * 17:30), which use the same Chrome. Six since 25/12/2026, three before.
 */
export const PLANNER_PASSES: readonly number[] = [at(8, 20), at(11, 20), at(12, 50), at(15, 20), at(19, 20), at(21, 20)]

/** A pass starts up to 20 minutes late, lasts a few, and the sorting follows within 10. */
const READY_AFTER_MINUTES = 30

const PARIS_CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
})

export function parisTime(now: Date): ParisTime {
  const parts = Object.fromEntries(PARIS_CLOCK.formatToParts(now).map(({ type, value }) => [type, value]))
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: at(Number(parts.hour), Number(parts.minute)) }
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** The nth pass still to come, 1 for the next one. */
export function upcomingPass(nth: number, now: Date): ParisTime {
  const { day, minutes } = parisTime(now)
  const leftToday = PLANNER_PASSES.filter((pass) => pass > minutes)
  if (nth <= leftToday.length) return { day, minutes: leftToday[nth - 1] }
  const later = nth - leftToday.length - 1
  return { day: addDays(day, 1 + Math.floor(later / PLANNER_PASSES.length)), minutes: PLANNER_PASSES[later % PLANNER_PASSES.length] }
}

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
