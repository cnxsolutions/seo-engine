// ─────────────────────────────────────────────────────────────────────────────
// « Paramètres » — what the screen shows, saves and puts back (docs/cadrage.md
// L8). The routes validate the request's shape and answer; the rules of a save
// live in src/core/domain/settings/groups.ts; this module joins them to the
// encryption, the table and the cache.
// ─────────────────────────────────────────────────────────────────────────────

import { googleRedirectUri } from '@/lib/google/auth'
import {
  describeGroup,
  hasFixedDestination,
  prepareSave,
  resolveGroup,
  SETTING_GROUP_IDS,
  type GroupView,
  type SettingGroupId,
  type SettingValues,
} from '@/src/core/domain/settings/groups'
import { readMasterKey, sealSettings } from './crypto'
import { refusalText, SETTINGS_TEXT } from './labels'
import { createSettingsRepository, type SettingsRepository } from './repository'
import { parseGroupInput } from './schemas'
import { serverValues } from './server-env'
import { processSettingsStore, type SettingsStore } from './store'

export interface SettingsServiceDeps {
  store: SettingsStore
  repository: SettingsRepository
  env: Readonly<Record<string, string | undefined>>
}

function defaults(): SettingsServiceDeps {
  return { store: processSettingsStore(), repository: createSettingsRepository(), env: process.env }
}

export interface SettingsScreen {
  groups: GroupView[]
  /** False without the server's encryption key: the screen shows, it does not save. */
  canSave: boolean
  googleRedirectUri: string
}

export async function readSettingsScreen(deps: SettingsServiceDeps = defaults()): Promise<SettingsScreen> {
  const settings = await deps.store.read()
  return {
    groups: SETTING_GROUP_IDS.map((id) => describeGroup(settings[id])),
    canSave: readMasterKey(deps.env).ok,
    googleRedirectUri: googleRedirectUri(deps.env),
  }
}

export type SettingsOutcome =
  | { ok: true; view: GroupView }
  | { ok: false; status: 400 | 503; message: string; field?: string }

export type CandidateOutcome =
  | { ok: true; values: SettingValues }
  | { ok: false; status: 400; message: string; field?: string }

/**
 * The values a save would store — or a check would use — from the request's
 * body: the shape checked, then a blank secret kept only where `prepareSave`
 * allows it. A check goes through the same door as a save: it cannot send a
 * kept password to a server typed a moment ago either.
 *
 * One difference, for a check only: a group whose secrets can only go to one
 * service (`hasFixedDestination`) may be checked with the server's secret, so
 * that « Vérifier la clé » answers « is the key in force still good? » without
 * retyping it. A save still types every secret it stores.
 */
export async function candidateValues(
  group: SettingGroupId,
  body: unknown,
  deps: SettingsServiceDeps = defaults(),
  purpose: 'save' | 'check' = 'save',
): Promise<CandidateOutcome> {
  const parsed = parseGroupInput(group, body)
  if (!parsed.ok) {
    return parsed.field
      ? { ok: false, status: 400, message: refusalText(group, 'invalid', parsed.field), field: parsed.field }
      : { ok: false, status: 400, message: SETTINGS_TEXT.failed }
  }

  const current = (await deps.store.read())[group]
  const lendsServerSecret = purpose === 'check' && current.source === 'server' && hasFixedDestination(group)
  const previous = current.source === 'screen' || lendsServerSecret ? current.values : null
  const prepared = prepareSave(group, previous, parsed.values)
  if (!prepared.ok) {
    const { code, field } = prepared.refusal
    return { ok: false, status: 400, message: refusalText(group, code, field), field }
  }
  return { ok: true, values: prepared.values }
}

export async function saveGroup(group: SettingGroupId, body: unknown, deps: SettingsServiceDeps = defaults()): Promise<SettingsOutcome> {
  const master = readMasterKey(deps.env)
  if (!master.ok) return { ok: false, status: 503, message: SETTINGS_TEXT.closed }

  const candidate = await candidateValues(group, body, deps)
  if (!candidate.ok) return candidate

  const updatedAt = await deps.repository.save(group, sealSettings(master.key, group, candidate.values))
  deps.store.forget()
  // The fact, never a value: the journal is read by more people than the screen.
  console.info(`[settings] « ${group} » enregistré depuis Paramètres`)
  return { ok: true, view: describeGroup(resolveGroup(group, { values: candidate.values, updatedAt }, serverValues(group, deps.env))) }
}

export async function revertGroup(group: SettingGroupId, deps: SettingsServiceDeps = defaults()): Promise<SettingsOutcome> {
  await deps.repository.remove(group)
  deps.store.forget()
  console.info(`[settings] « ${group} » rendu aux valeurs du serveur`)
  return { ok: true, view: describeGroup(resolveGroup(group, null, serverValues(group, deps.env))) }
}
