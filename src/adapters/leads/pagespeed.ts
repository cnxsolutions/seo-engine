// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — Google's own test of a site on a phone (PageSpeed Insights v5)
// docs/cadrage-leads.md § P9 (P9b)
// ─────────────────────────────────────────────────────────────────────────────
//
// Google opens the page itself, on a simulated phone: nothing here reaches the
// site. The key travels in a header, never in an address that a log could keep.
// It is free, and may be restricted to the server's IP address: refused from
// anywhere else, which is what a restriction is for.
//
// A test that fails is a missing block of the audit, not an audit that fails.
// What Google answered is told without the address tested (R14).

import { z } from 'zod'
import type { PhoneTest } from '@/src/core/domain/leads/audit'

const ENDPOINT = 'https://pagespeedonline.googleapis.com/pagespeedonline/v5/runPagespeed'
/** A slow site takes Google most of a minute. */
const TEST_TIMEOUT_MS = 75_000
/** The check of the key waits on a screen, behind nginx, which gives up after a minute. */
const CHECK_TIMEOUT_MS = 45_000
/** A tiny page nobody owns: what is checked is the key. */
const CHECK_PAGE = 'https://example.com/'

export interface PageSpeedDeps {
  fetch: typeof fetch
}

export type PhoneTestResult = { ok: true; test: PhoneTest } | { ok: false; reason: string }

const Score = z.object({ score: z.number().min(0).max(1).nullable() }).optional()
const Answer = z.object({
  lighthouseResult: z.object({
    runtimeError: z.object({ code: z.string().optional() }).optional(),
    categories: z.object({ performance: Score, accessibility: Score, 'best-practices': Score, seo: Score }),
    audits: z.object({ 'largest-contentful-paint': z.object({ numericValue: z.number().nonnegative().optional() }).optional() }),
  }),
})

const outOf100 = (category: z.infer<typeof Score>): number | null => (category?.score == null ? null : Math.round(category.score * 100))

export async function testOnPhone(siteUrl: string, apiKey: string, deps: PageSpeedDeps = { fetch }): Promise<PhoneTestResult> {
  let response: Response
  try {
    response = await call(siteUrl, ['performance', 'accessibility', 'best-practices', 'seo'], apiKey, TEST_TIMEOUT_MS, deps)
  } catch (error) {
    return { ok: false, reason: error instanceof Error && error.name === 'TimeoutError' ? 'Google a mis trop de temps' : 'Google PageSpeed injoignable' }
  }
  if (!response.ok) return { ok: false, reason: await refusalOf(response) }

  const answer = Answer.safeParse(await response.json().catch(() => null))
  if (!answer.success) return { ok: false, reason: 'réponse de PageSpeed illisible' }
  const { runtimeError, categories, audits } = answer.data.lighthouseResult
  if (runtimeError?.code && runtimeError.code !== 'NO_ERROR') return { ok: false, reason: `page non testée par Google (${runtimeError.code})` }
  const display = audits['largest-contentful-paint']?.numericValue
  return {
    ok: true,
    test: {
      speed: outOf100(categories.performance),
      accessibility: outOf100(categories.accessibility),
      quality: outOf100(categories['best-practices']),
      seo: outOf100(categories.seo),
      mainContentMs: display === undefined ? null : Math.round(display),
    },
  }
}

/** « Vérifier la clé » (Paramètres): a real test of a tiny page, from the server that will use the key. */
export async function checkPageSpeedKey(apiKey: string, deps: PageSpeedDeps = { fetch }): Promise<{ ok: boolean; message: string }> {
  const response = await call(CHECK_PAGE, ['seo'], apiKey, CHECK_TIMEOUT_MS, deps)
  if (response.ok) return { ok: true, message: 'Clé acceptée par Google PageSpeed, depuis ce serveur.' }
  return { ok: false, message: await refusalOf(response) }
}

function call(siteUrl: string, categories: readonly string[], apiKey: string, timeoutMs: number, deps: PageSpeedDeps): Promise<Response> {
  const query = new URLSearchParams({ url: siteUrl, strategy: 'mobile', locale: 'fr' })
  for (const category of categories) query.append('category', category)
  return deps.fetch(`${ENDPOINT}?${query}`, { headers: { 'X-Goog-Api-Key': apiKey, Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) })
}

const Refusal = z.object({
  error: z.object({ message: z.string().default(''), details: z.array(z.object({ reason: z.string().optional() })).default([]) }),
})
const ADDRESS = /originating IP address of the call \(([0-9a-f.:]+)\)/i

/** Google's refusal, in the words of whoever can fix it. */
async function refusalOf(response: Response): Promise<string> {
  const body = Refusal.safeParse(await response.json().catch(() => null))
  const reason = body.success ? body.data.error.details.find((detail) => detail.reason)?.reason ?? '' : ''
  const address = body.success ? ADDRESS.exec(body.data.error.message)?.[1] : undefined
  switch (reason) {
    case 'API_KEY_INVALID':
      return 'Google ne connaît pas cette clé : vérifiez qu’elle est copiée en entier.'
    case 'API_KEY_IP_ADDRESS_BLOCKED':
      return `La clé refuse l’adresse de ce serveur${address ? ` (${address})` : ''} : ajoutez-la aux adresses IP autorisées de la clé, dans Google Cloud.`
    case 'API_KEY_SERVICE_BLOCKED':
      return 'La clé est limitée à d’autres API : autorisez « PageSpeed Insights API » dans ses restrictions, dans Google Cloud.'
    case 'SERVICE_DISABLED':
      return '« PageSpeed Insights API » n’est pas activée dans le projet Google Cloud de cette clé.'
  }
  if (response.status === 429) return 'Quota de PageSpeed atteint : réessayez plus tard.'
  return `Google PageSpeed a répondu ${response.status}${reason ? ` (${reason})` : ''}.`
}
