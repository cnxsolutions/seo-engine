// The table of « Paramètres » (migration 028): one row per group saved on the
// screen, its values encrypted (lib/settings/crypto.ts). Service key only — RLS
// is on with no policy, the browser never reads it.

import { createServiceClient } from '@/lib/supabase'
import { isSettingGroupId, type SettingGroupId } from '@/src/core/domain/settings/groups'

export interface SettingsRow {
  group: SettingGroupId
  payload: string
  updatedAt: string
}

export interface SettingsRepository {
  readAll(): Promise<SettingsRow[]>
  /** Writes the group's row and returns its new `updated_at`. */
  save(group: SettingGroupId, payload: string): Promise<string>
  remove(group: SettingGroupId): Promise<void>
}

export function createSettingsRepository(): SettingsRepository {
  return {
    async readAll() {
      const { data, error } = await createServiceClient().from('app_settings').select('group_id, payload, updated_at')
      if (error) throw new Error(`lecture des paramètres : ${error.message}`)
      return (data ?? []).flatMap((row: { group_id: string; payload: string; updated_at: string }) =>
        isSettingGroupId(row.group_id) ? [{ group: row.group_id, payload: row.payload, updatedAt: row.updated_at }] : [],
      )
    },

    async save(group, payload) {
      const { data, error } = await createServiceClient()
        .from('app_settings')
        .upsert({ group_id: group, payload, updated_at: new Date().toISOString() }, { onConflict: 'group_id' })
        .select('updated_at')
        .single()
      if (error) throw new Error(`enregistrement des paramètres « ${group} » : ${error.message}`)
      return (data as { updated_at: string }).updated_at
    },

    async remove(group) {
      const { error } = await createServiceClient().from('app_settings').delete().eq('group_id', group)
      if (error) throw new Error(`retrait des paramètres « ${group} » : ${error.message}`)
    },
  }
}
