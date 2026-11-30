// ─────────────────────────────────────────────────────────────────────────────
// The settings in force: for each group, the screen's values if they were saved
// and can be decrypted, the server's .env otherwise (decision 25).
//
// Read often (each AI call, each scheduler pass), changed rarely: kept in memory
// for a minute and dropped at once when « Paramètres » saves. The default store
// lives on `globalThis`, not in this module: Next loads the scheduler
// (instrumentation.ts) and the routes in separate module graphs, and a save
// made by a route must reach the cache the scheduler reads. One process, one
// instance (CLAUDE.md), so one cache is the whole truth.
//
// A database that cannot be read keeps the last good settings; with none, the
// server's. A group that cannot be decrypted falls back to the server's values
// and says so on the screen — one log line, not one per call.
// ─────────────────────────────────────────────────────────────────────────────

import {
  resolveGroup,
  SETTING_GROUP_IDS,
  type ResolvedGroup,
  type SettingGroupId,
} from '@/src/core/domain/settings/groups'
import { openSettings, readMasterKey } from './crypto'
import { createSettingsRepository, type SettingsRepository, type SettingsRow } from './repository'
import { serverValues } from './server-env'

export type SettingsSnapshot = Readonly<Record<SettingGroupId, ResolvedGroup>>

export interface SettingsStoreDeps {
  repository: SettingsRepository
  env: Readonly<Record<string, string | undefined>>
  now: () => number
}

export interface SettingsStore {
  read(): Promise<SettingsSnapshot>
  /** Drops the cache: the next read goes back to the database. */
  forget(): void
}

export const SETTINGS_TTL_MS = 60_000

export function createSettingsStore(deps: SettingsStoreDeps): SettingsStore {
  let snapshot: { at: number; groups: SettingsSnapshot } | null = null
  let inflight: Promise<SettingsSnapshot> | null = null
  let generation = 0
  const reported = new Set<string>()

  const reportOnce = (message: string) => {
    if (reported.has(message)) return
    reported.add(message)
    console.warn(`[settings] ${message}`)
  }

  async function load(): Promise<SettingsSnapshot> {
    const started = generation
    let rows: SettingsRow[]
    try {
      rows = await deps.repository.readAll()
    } catch (error) {
      reportOnce(`${error instanceof Error ? error.message : String(error)} — valeurs ${snapshot ? 'précédentes' : 'du serveur'} gardées`)
      // Kept for another minute: a base that is down is not asked on every AI call.
      if (snapshot) {
        if (started === generation) snapshot = { at: deps.now(), groups: snapshot.groups }
        return snapshot.groups
      }
      rows = []
    }

    const master = readMasterKey(deps.env)
    const groups = {} as Record<SettingGroupId, ResolvedGroup>
    for (const id of SETTING_GROUP_IDS) {
      const row = rows.find((candidate) => candidate.group === id)
      const server = serverValues(id, deps.env)
      if (!row) {
        groups[id] = resolveGroup(id, null, server)
        continue
      }
      try {
        if (!master.ok) throw new Error(master.reason)
        groups[id] = resolveGroup(id, { values: openSettings(master.key, id, row.payload), updatedAt: row.updatedAt }, server)
      } catch (error) {
        reportOnce(`« ${id} » enregistré dans Paramètres mais illisible (${error instanceof Error ? error.message : String(error)}) : valeurs du serveur utilisées`)
        groups[id] = resolveGroup(id, null, server, true)
      }
    }

    // A save that happened while this read was in flight wins: do not cache
    // what was read before it.
    if (started === generation) snapshot = { at: deps.now(), groups }
    return groups
  }

  return {
    async read() {
      if (snapshot && deps.now() - snapshot.at < SETTINGS_TTL_MS) return snapshot.groups
      inflight ??= load().finally(() => {
        inflight = null
      })
      return inflight
    },
    forget() {
      generation += 1
      snapshot = null
      inflight = null
      reported.clear()
    },
  }
}

// ─── The process's store ─────────────────────────────────────────────────────

const STORE_KEY = Symbol.for('seo-engine.settings-store')

export function processSettingsStore(): SettingsStore {
  const holder = globalThis as typeof globalThis & { [STORE_KEY]?: SettingsStore }
  holder[STORE_KEY] ??= createSettingsStore({ repository: createSettingsRepository(), env: process.env, now: Date.now })
  return holder[STORE_KEY]
}

export async function settingsOf(group: SettingGroupId): Promise<ResolvedGroup> {
  return (await processSettingsStore().read())[group]
}
