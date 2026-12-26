// ─────────────────────────────────────────────────────────────────────────────
// The place of the profiles on Google Maps, once a week (F2, POS-2)
// SEO Engine - Called by the scheduler on Tuesdays, and by « Mesurer maintenant ».
// ─────────────────────────────────────────────────────────────────────────────
//
// Seen by a stranger, from the centre of the town (R4). Each pair of keywords is
// kept as soon as it is read: a measure cut in the middle loses the rest, not
// what it had.

import { supabaseIndexRequestStore, type IndexRequestStore } from '@/lib/indexing/request-store'
import { isMeasureDue, MAX_KEYWORDS_PER_CALL, townOf, type Point } from '@/src/core/domain/gbp/ranking'
import { parisTime } from '@/src/core/domain/keywords/queue'
import { mapsBrowserFromEnv, type MapsBrowser } from './browser'
import { supabasePositionStore, type MapsProfile, type PositionStore } from './maps-store'

export interface PositionDeps {
  store: PositionStore
  /** `null` when the server's Chrome is not set up: the feature is off. */
  browser: MapsBrowser | null
  session: Pick<IndexRequestStore, 'session'>
  now(): Date
  pause(ms: number): Promise<void>
}

export const defaultPositionDeps = (): PositionDeps => ({
  store: supabasePositionStore,
  browser: mapsBrowserFromEnv(),
  session: supabaseIndexRequestStore,
  now: () => new Date(),
  pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
})

/** `no_town`: neither the profile nor the owner says where to look from; `no_keyword`: nothing is followed. */
export type MeasureOutcome = 'ok' | 'challenge' | 'failed' | 'busy' | 'no_town' | 'no_keyword'
export type MeasureRefusal = 'off' | 'stopped' | 'running'

const PAUSE_BETWEEN_CALLS_MS = 8_000

/** Claims the measure, or says why it cannot start. What follows takes minutes: `run` is what is left to do. */
export async function startMeasure(profile: MapsProfile, deps: PositionDeps = defaultPositionDeps()): Promise<{ refusal: MeasureRefusal } | { run: () => Promise<MeasureOutcome> }> {
  const { browser, session, store } = deps
  if (!browser) return { refusal: 'off' }
  // Google stopped the account: this Chrome is not signed in to it, but it knocks from the same address (R3).
  if ((await session.session()).status !== 'ok') return { refusal: 'stopped' }
  if (!(await store.claim(profile.id, deps.now()))) return { refusal: 'running' }
  return {
    run: async () => {
      let answer: { outcome: MeasureOutcome; detail: string | null }
      try {
        answer = await measure(profile, browser, deps)
      } catch (error) {
        answer = { outcome: 'failed', detail: error instanceof Error ? error.message : String(error) }
      }
      await store.finish(profile.id, answer.outcome, answer.detail)
      console.log(`[maps] ${profile.id} : ${answer.outcome}`, answer.detail ?? '')
      return answer.outcome
    },
  }
}

async function measure(profile: MapsProfile, browser: MapsBrowser, deps: PositionDeps): Promise<{ outcome: MeasureOutcome; detail: string | null }> {
  const { store } = deps
  const keywords = await store.trackedKeywords(profile.id)
  if (keywords.length === 0) return { outcome: 'no_keyword', detail: null }

  const seen = await pointOf(profile, browser, deps)
  if (!('lat' in seen)) return seen

  const day = parisTime(deps.now()).day
  let read = 0
  for (let index = 0; index < keywords.length; index += MAX_KEYWORDS_PER_CALL) {
    if (index > 0) await deps.pause(PAUSE_BETWEEN_CALLS_MS)
    const batch = keywords.slice(index, index + MAX_KEYWORDS_PER_CALL)
    const { outcome, detail, positions } = await browser.positions(batch.map(({ keyword }) => keyword), seen, profile.feature)
    // Matched by its text: an answer about anything else is ignored.
    const kept = batch.flatMap(({ id, keyword }) => positions.filter((position) => position.keyword === keyword).map((position) => ({ ...position, keywordId: id })))
    if (kept.length > 0) await store.savePositions(day, kept)
    read += kept.filter((position) => position.outcome !== 'unreadable').length
    // Taken, or asked whether it is a robot: the rest waits for another day.
    if (outcome === 'challenge' || outcome === 'busy') return { outcome, detail }
  }
  return read > 0 ? { outcome: 'ok', detail: read < keywords.length ? `${read} mot(s)-clé(s) lu(s) sur ${keywords.length}` : null } : { outcome: 'failed', detail: 'Aucune liste de résultats lue.' }
}

/** The centre of its town: asked to Maps once, then kept. */
async function pointOf(profile: MapsProfile, browser: MapsBrowser, { store, pause }: PositionDeps): Promise<Point | { outcome: MeasureOutcome; detail: string | null }> {
  if (profile.search_lat !== null && profile.search_lng !== null) return { lat: profile.search_lat, lng: profile.search_lng }
  const area = profile.search_area ?? townOf(profile.address_line)
  if (!area) return { outcome: 'no_town', detail: null }
  const { outcome, detail, point } = await browser.point(area)
  if (!point) return { outcome: outcome === 'ok' ? 'failed' : outcome, detail }
  await store.savePoint(profile.id, area, point)
  await pause(PAUSE_BETWEEN_CALLS_MS)
  return point
}

export interface MeasurePassReport {
  status: 'done' | 'off' | 'stopped'
  measured: number
  failed: number
}

/** The Tuesday pass: every profile that follows keywords and was not measured this week, one at a time. */
export async function measureDueProfiles(deps: PositionDeps = defaultPositionDeps()): Promise<MeasurePassReport> {
  const report: MeasurePassReport = { status: 'done', measured: 0, failed: 0 }
  const now = deps.now()
  const due = (await deps.store.followed()).filter((profile) => isMeasureDue(profile, now))
  for (const [index, profile] of due.entries()) {
    if (index > 0) await deps.pause(PAUSE_BETWEEN_CALLS_MS)
    const started = await startMeasure(profile, deps)
    if ('refusal' in started) {
      if (started.refusal === 'running') continue
      return { ...report, status: started.refusal }
    }
    const outcome = await started.run()
    if (outcome === 'ok') report.measured++
    else report.failed++
    if (outcome === 'challenge') return { ...report, status: 'stopped' }
  }
  if (due.length > 0) console.log(`[maps] passage : ${report.measured} fiche(s) mesurée(s), ${report.failed} en échec`)
  return report
}
