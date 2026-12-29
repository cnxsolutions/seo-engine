// The settings as the rest of the engine asks for them: one function per need,
// null when the group is configured nowhere. Callers say what is missing in
// their own words (« Clé OpenAI absente : à saisir dans Paramètres »).

import { parseDepartments } from '@/src/core/domain/leads/established'
import { DEFAULT_PRIORITY_ACTIVITIES, parseActivityList } from '@/src/core/domain/leads/qualification'
import { readSignature, type Signature } from '@/src/core/domain/leads/signature'
import { hasValue, type SettingValues } from '@/src/core/domain/settings/groups'
import { settingsOf } from './store'

async function secretOf(group: 'openai' | 'anthropic' | 'serpapi' | 'pagespeed'): Promise<string | null> {
  const { values } = await settingsOf(group)
  return hasValue(values.apiKey) ? String(values.apiKey) : null
}

export const openAiKey = (): Promise<string | null> => secretOf('openai')
export const anthropicKey = (): Promise<string | null> => secretOf('anthropic')
export const serpApiKey = (): Promise<string | null> => secretOf('serpapi')
export const pageSpeedKey = (): Promise<string | null> => secretOf('pagespeed')

export async function googleOAuthClient(): Promise<{ clientId: string; clientSecret: string } | null> {
  const { values } = await settingsOf('google_oauth')
  if (!hasValue(values.clientId) || !hasValue(values.clientSecret)) return null
  return { clientId: String(values.clientId), clientSecret: String(values.clientSecret) }
}

/** The e-mail group's values, to be read by lib/email/config.ts. */
export async function emailValues(): Promise<SettingValues> {
  return (await settingsOf('email')).values
}

/** The prospecting's own SMTP group (P5), read by lib/email/config.ts like the clients' one. */
export async function prospectingEmailValues(): Promise<SettingValues> {
  return (await settingsOf('prospection_email')).values
}

/** What Brevo must present to report a bounce or a complaint; null: the webhook refuses everything. */
export async function leadsWebhookSecret(): Promise<string | null> {
  const { values } = await settingsOf('prospection_email')
  return hasValue(values.webhookSecret) ? String(values.webhookSecret) : null
}

/** Who signs the e-mails to the prospects (P9c); null until typed on the screen: none is rendered. */
export async function prospectSignature(): Promise<Signature | null> {
  return readSignature((await settingsOf('prospection_email')).values)
}

export interface ProspectionSettings {
  /** The switch of docs/cadrage-leads.md § 4.6. False when the group is configured nowhere. */
  enabled: boolean
  sireneKey: string | null
}

export async function prospectionSettings(): Promise<ProspectionSettings> {
  const { values } = await settingsOf('prospection')
  return {
    enabled: values.enabled === true,
    sireneKey: hasValue(values.sireneKey) ? String(values.sireneKey) : null,
  }
}

/** Whose accounting firms already in business are collected (P9e), in the order typed; none: nothing is. */
export async function accountantDepartments(): Promise<readonly string[]> {
  const { values } = await settingsOf('prospection')
  return hasValue(values.accountantDepartments) ? parseDepartments(String(values.accountantDepartments)).codes : []
}

/**
 * The activities served first (R2b): the codes typed in Paramètres >
 * Prospection, or building, architects and landscapers when none is. A typed
 * entry that is not a code is ignored, never a reason to drop the others.
 */
export async function priorityActivities(): Promise<readonly string[]> {
  const { values } = await settingsOf('prospection')
  const typed = hasValue(values.priorityActivities) ? parseActivityList(String(values.priorityActivities)).codes : []
  return typed.length > 0 ? typed : DEFAULT_PRIORITY_ACTIVITIES
}
