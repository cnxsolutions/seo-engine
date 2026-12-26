// ─────────────────────────────────────────────────────────────────────────────
// The Google profiles: found, then read once a week (F1, FIC-1, FIC-2)
// SEO Engine - Called by the scheduler and by the two buttons of « Réglages ».
// ─────────────────────────────────────────────────────────────────────────────
//
// Same Chrome and same Google session as « Demander l'indexation » and the
// keyword searches: blocked there, nothing opens here, and the reverse. A
// sign-in page or a challenge stops every one of them (R3).

import { supabaseIndexRequestStore, type IndexRequestStore } from '@/lib/indexing/request-store'
import { isDueThisWeek, wantsAPerson } from '@/src/core/domain/gbp/profile'
import { parisTime } from '@/src/core/domain/keywords/queue'
import { profileBrowserFromEnv, type BrowserOutcome, type ProfileBrowser } from './browser'
import { supabaseProfileStore, type Profile, type ProfileStore } from './profile-store'

export interface ProfileDeps {
  store: ProfileStore
  /** `null` when the server's Chrome is not set up: the feature is off. */
  browser: ProfileBrowser | null
  session: Pick<IndexRequestStore, 'session' | 'blockSession'>
  now(): Date
  pause(ms: number): Promise<void>
}

export const defaultProfileDeps = (): ProfileDeps => ({
  store: supabaseProfileStore,
  browser: profileBrowserFromEnv(),
  session: supabaseIndexRequestStore,
  now: () => new Date(),
  pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
})

/** `off`: no Chrome on this server; `stopped`: Google waits for someone to sign in. */
export type ProfileGesture = BrowserOutcome | 'off' | 'stopped'

/** The gate of every action: the browser, or why it stays closed. */
async function openBrowser({ browser, session }: ProfileDeps): Promise<ProfileBrowser | 'off' | 'stopped'> {
  if (!browser) return 'off'
  return (await session.session()).status === 'ok' ? browser : 'stopped'
}

async function stopIfAsked(outcome: BrowserOutcome, detail: string | null, { session }: ProfileDeps, now: Date): Promise<void> {
  if (!wantsAPerson(outcome)) return
  await session.blockSession(outcome, detail, now)
  console.error(`[fiches] ARRÊT : ${outcome}, plus aucune action de Chrome avant reconnexion`, detail)
}

/** « Chercher les fiches »: what the Google account manages, whatever the site. */
export async function refreshProfiles(deps: ProfileDeps = defaultProfileDeps()): Promise<ProfileGesture> {
  const browser = await openBrowser(deps)
  if (typeof browser === 'string') return browser
  const { outcome, detail, profiles } = await browser.list()
  const now = deps.now()
  await stopIfAsked(outcome, detail, deps, now)
  if (outcome === 'ok' && profiles.length > 0) await deps.store.saveListed(profiles, now)
  if (outcome !== 'ok') console.warn(`[fiches] liste non lue : ${outcome}`, detail)
  return outcome
}

/** One profile, now. */
export async function readProfile(profile: Pick<Profile, 'id' | 'listing'>, deps: ProfileDeps = defaultProfileDeps()): Promise<ProfileGesture> {
  const browser = await openBrowser(deps)
  if (typeof browser === 'string') return browser
  const { outcome, detail, reading } = await browser.read(profile.listing)
  const now = deps.now()
  await stopIfAsked(outcome, detail, deps, now)
  // Nothing was opened: not an attempt, the next pass takes it.
  if (outcome === 'busy') return outcome
  if (outcome === 'ok' && reading) {
    await deps.store.storeReading(profile.id, parisTime(now).day, reading, now)
    console.log(`[fiches] ${profile.id} lue : ${reading.reviews.length} avis`)
    return outcome
  }
  await deps.store.noteFailure(profile.id, outcome === 'ok' ? 'failed' : outcome, detail, now)
  console.warn(`[fiches] ${profile.id} non lue : ${outcome}`, detail)
  return outcome === 'ok' ? 'failed' : outcome
}

const PAUSE_BETWEEN_PROFILES_MS = 20_000

export interface ProfilePassReport {
  status: 'done' | 'off' | 'stopped'
  read: number
  failed: number
}

/** The morning pass: every linked profile whose week is not read yet, one at a time. */
export async function readDueProfiles(deps: ProfileDeps = defaultProfileDeps()): Promise<ProfilePassReport> {
  const report: ProfilePassReport = { status: 'done', read: 0, failed: 0 }
  const door = await openBrowser(deps)
  if (typeof door === 'string') return { ...report, status: door }

  const now = deps.now()
  const due = (await deps.store.linked()).filter((profile) => isDueThisWeek(profile.last_synced_at, profile.read_tried_at, now))
  if (due.length === 0) return report
  // Whether a profile is verified is only said by the list: read again with them.
  if (wantsAPerson(await refreshProfiles(deps))) return { ...report, status: 'stopped' }
  for (const [index, profile] of due.entries()) {
    if (index > 0) await deps.pause(PAUSE_BETWEEN_PROFILES_MS)
    try {
      const outcome = await readProfile(profile, deps)
      if (outcome === 'ok') report.read++
      else report.failed++
      if (outcome === 'stopped' || wantsAPerson(outcome)) return { ...report, status: 'stopped' }
    } catch (error) {
      report.failed++
      console.error(`[fiches] ${profile.id} :`, error instanceof Error ? error.message : error)
    }
  }
  console.log(`[fiches] passage : ${report.read} lue(s), ${report.failed} en échec`)
  return report
}
