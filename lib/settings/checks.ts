// ─────────────────────────────────────────────────────────────────────────────
// The « Vérifier » buttons of Paramètres: each one tries the values typed on the
// screen against the real service, before (or without) saving them.
//
// The AI checks ask for ONE token of the cheapest model rather than listing the
// models: a key that is valid but out of credit lists its models perfectly well,
// and that is precisely the failure an operator needs to see (an OpenAI account
// without credit stopped the drafting for days). One token costs a fraction of
// a cent.
// ─────────────────────────────────────────────────────────────────────────────

import { DEFAULT_ANTHROPIC_MODEL } from '@/lib/ai/anthropic'
import { isOutOfCredit } from '@/lib/ai/availability'
import { readEmailConfig } from '@/lib/email/config'
import { emailFrame, escapeHtml, paragraph } from '@/lib/email/layout'
import { createSmtpMailer, type Mailer } from '@/lib/email/mailer'
import type { SmtpSettings } from '@/lib/email/config'
import { getServiceAccountAccessToken, INDEXING_SCOPE } from '@/lib/google/indexing-api'
import { readAccount } from '@/lib/serp/account'
import { checkPageSpeedKey } from '@/src/adapters/leads/pagespeed'
import { checkSireneKey } from '@/src/adapters/leads/sirene'
import type { RateLimitRule } from '@/src/core/domain/client-access/policy'
import { parseServiceAccount, type SettingGroupId, type SettingValues } from '@/src/core/domain/settings/groups'
import { GROUP_TEXT } from './labels'

/** Each check calls a paid or rate-limited service: a handful per quarter of an hour is plenty. */
export const SETTINGS_CHECKS: RateLimitRule = { limit: 20, windowMs: 15 * 60 * 1000 }

const TIMEOUT_MS = 15_000

export interface CheckResult {
  ok: boolean
  message: string
}

export interface CheckDeps {
  fetch: typeof fetch
  mailer: (smtp: SmtpSettings, from: string) => Mailer
  env: Readonly<Record<string, string | undefined>>
}

function defaults(): CheckDeps {
  return { fetch, mailer: createSmtpMailer, env: process.env }
}

export function hasCheck(group: SettingGroupId): boolean {
  return GROUP_TEXT[group].check !== null
}

export async function runCheck(group: SettingGroupId, values: SettingValues, deps: CheckDeps = defaults()): Promise<CheckResult> {
  try {
    switch (group) {
      case 'email':
        return await checkEmail(values, deps)
      case 'openai':
        return await checkOpenAi(String(values.apiKey), deps)
      case 'anthropic':
        return await checkAnthropic(String(values.apiKey), deps)
      case 'serpapi':
        return await checkSerpApi(String(values.apiKey))
      case 'google_indexing':
        return await checkIndexing(String(values.credentials))
      case 'google_oauth':
        return { ok: false, message: 'Ce groupe se vérifie en reconnectant un site depuis ses Réglages.' }
      case 'prospection':
        return await checkSireneKey(String(values.sireneKey), deps)
      case 'pagespeed':
        return await checkPageSpeedKey(String(values.apiKey), deps)
      case 'prospection_email':
        return await checkProspectingEmail(values, deps)
    }
  } catch (error) {
    return { ok: false, message: `Service injoignable : ${error instanceof Error ? error.message : String(error)}` }
  }
}

// ─── E-mails ─────────────────────────────────────────────────────────────────

async function checkEmail(values: SettingValues, deps: CheckDeps): Promise<CheckResult> {
  const config = readEmailConfig(values, deps.env)
  if (!config.ok) return { ok: false, message: sentence(config.reason) }
  const to = config.config.operatorEmail
  if (!to) return { ok: false, message: `Saisissez « ${GROUP_TEXT.email.fields.operatorEmail.label} » : l’e-mail de test part vers elle.` }

  try {
    await deps.mailer(config.config.smtp, config.config.from).send({
      to,
      subject: 'E-mail de test du moteur SEO',
      html: emailFrame({
        eyebrow: 'Paramètres',
        title: 'E-mail de test',
        body: paragraph(`Si vous lisez ceci, le serveur d’envoi <strong>${escapeHtml(config.config.smtp.host)}</strong> fonctionne : les nouvelles des demandes partiront par lui.`),
        action: null,
        footer: 'Envoyé depuis les Paramètres du moteur SEO de CNX Solutions.',
      }),
      text: `Si vous lisez ceci, le serveur d’envoi ${config.config.smtp.host} fonctionne : les nouvelles des demandes partiront par lui.`,
      headers: {},
    })
  } catch (error) {
    return { ok: false, message: `Le serveur d’envoi a refusé : ${error instanceof Error ? error.message : String(error)}` }
  }
  return { ok: true, message: `E-mail de test envoyé à ${to}. Vérifiez qu’il est bien arrivé, au besoin dans les indésirables.` }
}

/**
 * The prospecting's SMTP sends its test to the sender itself, contact@: the
 * box where the prospects' answers land. Reading it there also shows whether
 * Brevo rewrote its links (R9: its click tracking must be off).
 */
async function checkProspectingEmail(values: SettingValues, deps: CheckDeps): Promise<CheckResult> {
  const config = readEmailConfig({ ...values, operatorEmail: '' }, deps.env)
  if (!config.ok) return { ok: false, message: sentence(config.reason) }
  const to = senderAddress(config.config.from)
  if (!to) return { ok: false, message: `« ${GROUP_TEXT.prospection_email.fields.from.label} » n’est pas une adresse.` }

  try {
    await deps.mailer(config.config.smtp, config.config.from).send({
      to,
      subject: 'E-mail de test de la prospection',
      html: emailFrame({
        eyebrow: 'Paramètres',
        title: 'E-mail de test de la prospection',
        body:
          paragraph(`Si vous lisez ceci, le serveur <strong>${escapeHtml(config.config.smtp.host)}</strong> envoie les e-mails aux prospects.`) +
          paragraph(`Survolez ce lien : <a href="https://www.cnx-solutions.fr/">www.cnx-solutions.fr</a>. S’il ne mène pas directement à cnx-solutions.fr, le suivi des clics de Brevo est actif : coupez-le avant le premier envoi.`),
        action: null,
        footer: 'Envoyé depuis les Paramètres du moteur SEO de CNX Solutions.',
      }),
      text: `Si vous lisez ceci, le serveur ${config.config.smtp.host} envoie les e-mails aux prospects. Lien de contrôle : https://www.cnx-solutions.fr/`,
      headers: {},
    })
  } catch (error) {
    return { ok: false, message: `Le serveur d’envoi a refusé : ${error instanceof Error ? error.message : String(error)}` }
  }
  return { ok: true, message: `E-mail de test envoyé à ${to}. Vérifiez qu’il est arrivé, et que son lien n’a pas été réécrit par Brevo.` }
}

/** `contact@cnx-solutions.fr` out of `CNX Solutions <contact@cnx-solutions.fr>`. */
export function senderAddress(from: string): string | null {
  const address = (/<([^<>\s]+@[^<>\s]+)>$/.exec(from)?.[1] ?? from).trim()
  return /^[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+$/.test(address) ? address : null
}

// ─── OpenAI, Anthropic ───────────────────────────────────────────────────────

async function checkOpenAi(apiKey: string, deps: CheckDeps): Promise<CheckResult> {
  const response = await deps.fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-4o-mini', max_completion_tokens: 1, messages: [{ role: 'user', content: 'ok' }] }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (response.ok) return { ok: true, message: 'Clé valide, crédit disponible.' }
  const body = (await response.json().catch(() => null)) as { error?: { type?: string; code?: string; message?: string } } | null
  if (response.status === 401) return { ok: false, message: 'Clé refusée par OpenAI.' }
  if (response.status === 429 && isOutOfCredit(body?.error)) {
    return { ok: false, message: 'Clé valide, mais le crédit OpenAI est épuisé : plus aucune page ne se rédige avec GPT.' }
  }
  if (response.status === 429) return { ok: false, message: 'OpenAI limite les requêtes en ce moment ; réessayez dans une minute.' }
  return { ok: false, message: `OpenAI a répondu ${response.status}${body?.error?.message ? ` : ${body.error.message}` : '.'}` }
}

async function checkAnthropic(apiKey: string, deps: CheckDeps): Promise<CheckResult> {
  const response = await deps.fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: DEFAULT_ANTHROPIC_MODEL, max_tokens: 1, messages: [{ role: 'user', content: 'ok' }] }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (response.ok) return { ok: true, message: 'Clé valide, crédit disponible.' }
  const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null
  const detail = body?.error?.message ?? ''
  if (response.status === 401) return { ok: false, message: 'Clé refusée par Anthropic.' }
  if (/credit balance/i.test(detail)) {
    return { ok: false, message: 'Clé valide, mais le crédit Anthropic est épuisé : plus aucune page ne se rédige avec Claude.' }
  }
  if (response.status === 429 || response.status === 529) {
    return { ok: false, message: 'Anthropic est surchargé ou limite les requêtes ; réessayez dans une minute.' }
  }
  return { ok: false, message: `Anthropic a répondu ${response.status}${detail ? ` : ${detail}` : '.'}` }
}

// ─── SerpApi, Google ─────────────────────────────────────────────────────────

async function checkSerpApi(apiKey: string): Promise<CheckResult> {
  const { account, accountError } = await readAccount(apiKey)
  if (accountError || !account) return { ok: false, message: accountError ?? 'SerpApi n’a rien répondu.' }
  const plan = account.plan ? ` (offre ${account.plan})` : ''
  if (account.searchesLeft === 0) return { ok: false, message: `Clé valide, mais le quota de recherches est épuisé${plan}.` }
  if (account.searchesLeft === null) return { ok: true, message: `Clé valide${plan}.` }
  return { ok: true, message: `Clé valide : ${account.searchesLeft} recherches restantes${plan}.` }
}

async function checkIndexing(raw: string): Promise<CheckResult> {
  const account = parseServiceAccount(raw)
  if (!account) return { ok: false, message: 'Ce n’est pas la clé JSON d’un compte de service Google.' }
  try {
    await getServiceAccountAccessToken(account, INDEXING_SCOPE)
  } catch (error) {
    return { ok: false, message: `Google refuse ce compte : ${error instanceof Error ? error.message : String(error)}` }
  }
  return {
    ok: true,
    message: `Compte reconnu par Google : ${account.client_email}. Il doit aussi être propriétaire de chaque propriété Search Console.`,
  }
}

function sentence(reason: string): string {
  return reason.charAt(0).toUpperCase() + reason.slice(1)
}
