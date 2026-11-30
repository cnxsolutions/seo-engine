// The settings as the rest of the engine asks for them: one function per need,
// null when the group is configured nowhere. Callers say what is missing in
// their own words (« Clé OpenAI absente : à saisir dans Paramètres »).

import { hasValue, parseServiceAccount, type ServiceAccount, type SettingValues } from '@/src/core/domain/settings/groups'
import { settingsOf } from './store'

async function secretOf(group: 'openai' | 'anthropic' | 'serpapi'): Promise<string | null> {
  const { values } = await settingsOf(group)
  return hasValue(values.apiKey) ? String(values.apiKey) : null
}

export const openAiKey = (): Promise<string | null> => secretOf('openai')
export const anthropicKey = (): Promise<string | null> => secretOf('anthropic')
export const serpApiKey = (): Promise<string | null> => secretOf('serpapi')

export async function googleOAuthClient(): Promise<{ clientId: string; clientSecret: string } | null> {
  const { values } = await settingsOf('google_oauth')
  if (!hasValue(values.clientId) || !hasValue(values.clientSecret)) return null
  return { clientId: String(values.clientId), clientSecret: String(values.clientSecret) }
}

export async function googleServiceAccount(): Promise<ServiceAccount | null> {
  const { values } = await settingsOf('google_indexing')
  return hasValue(values.credentials) ? parseServiceAccount(String(values.credentials)) : null
}

/**
 * An indexing account is set, readable or not: the publication then tries it and
 * writes Google's refusal in its notes, rather than « not configured ».
 */
export async function indexingAccountConfigured(): Promise<boolean> {
  return (await settingsOf('google_indexing')).source !== 'none'
}

/** The e-mail group's values, to be read by lib/email/config.ts. */
export async function emailValues(): Promise<SettingValues> {
  return (await settingsOf('email')).values
}
