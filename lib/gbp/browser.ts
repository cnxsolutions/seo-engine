// ─────────────────────────────────────────────────────────────────────────────
// The Google profiles, through the server's Chrome (F1)
// SEO Engine - No Google API: the `indexer` container opens the owner's screens.
// ─────────────────────────────────────────────────────────────────────────────
//
// Same container, same token and same lock as « Demander l'indexation »
// (lib/indexing/requester.ts): it exposes actions, never the browser. Without
// INDEXER_URL and INDEXER_TOKEN the feature is off.

import { z } from 'zod'
import { PROFILE_OUTCOMES, type ListedProfile, type ProfileOutcome, type ProfileReading } from '@/src/core/domain/gbp/profile'

/** A reading takes 20 to 40 s, and waits a minute at most for Chrome to be free. */
const REQUEST_TIMEOUT_MS = 4 * 60 * 1000

/** `busy`: another action held Chrome all along. Nothing was opened. */
export type BrowserOutcome = ProfileOutcome | 'busy'

export interface ListAnswer {
  outcome: BrowserOutcome
  detail: string | null
  profiles: ListedProfile[]
}

export interface ReadingAnswer {
  outcome: BrowserOutcome
  detail: string | null
  reading: ProfileReading | null
}

export interface ProfileBrowser {
  list(): Promise<ListAnswer>
  read(listing: string): Promise<ReadingAnswer>
}

const count = z.number().int().nonnegative()
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const month = z.string().regex(/^\d{4}-\d{2}$/)
const digits = z.string().regex(/^\d{5,25}$/)
const figure = z.object({ value: count, change: z.number().finite().nullable() })
const answerOf = <T extends z.ZodRawShape>(shape: T) =>
  z.object({ outcome: z.enum(PROFILE_OUTCOMES as [ProfileOutcome, ...ProfileOutcome[]]), detail: z.string().max(2_000).nullable(), ...shape })

const LIST = answerOf({
  profiles: z.array(z.object({ listing: digits, feature: digits, name: z.string().min(1).max(200), address: z.string().max(300).nullable(), verified: z.boolean() })).max(200),
})

const READING = answerOf({
  reading: z
    .object({
      rating: z.number().min(1).max(5).nullable(),
      reviewCount: count.nullable(),
      reviews: z
        .array(z.object({
          key: z.string().min(1).max(300), author: z.string().max(120).nullable(), rating: z.number().int().min(1).max(5),
          text: z.string().max(2_000).nullable(), reviewedOn: day.nullable(), replied: z.boolean(),
        }))
        .max(5_000),
      period: z.object({ from: month, to: month }).nullable(),
      views: figure.nullable(),
      interactions: figure.nullable(),
      calls: count.nullable(),
      directions: count.nullable(),
      websiteClicks: count.nullable(),
      months: z.array(z.object({ month, interactions: count })).max(24),
      searches: z.array(z.object({ term: z.string().min(1).max(200), count, under: z.boolean() })).max(200),
      searchesTotal: count.nullable(),
    })
    .nullable(),
})

/** Only INDEXER_URL and INDEXER_TOKEN are read from it. */
export function profileBrowserFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
  fetchImpl: typeof fetch = fetch
): ProfileBrowser | null {
  const base = env.INDEXER_URL?.trim().replace(/\/+$/, '')
  const token = env.INDEXER_TOKEN?.trim()
  if (!base || !token) return null

  async function ask<T extends { outcome: string }>(path: string, body: object, schema: z.ZodType<T>): Promise<T | { outcome: 'busy' | 'failed'; detail: string }> {
    try {
      const response = await fetchImpl(`${base}${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      if (response.status === 409) return { outcome: 'busy', detail: 'Chrome est pris par une autre tâche.' }
      if (!response.ok) return { outcome: 'failed', detail: `indexer : HTTP ${response.status}` }
      const answer = schema.safeParse(await response.json())
      return answer.success ? answer.data : { outcome: 'failed', detail: 'indexer : réponse illisible' }
    } catch (error) {
      return { outcome: 'failed', detail: `indexer injoignable : ${error instanceof Error ? error.message : String(error)}` }
    }
  }

  return {
    list: async () => ({ profiles: [], ...(await ask('/profiles', {}, LIST)) }),
    read: async (listing) => ({ reading: null, ...(await ask('/profile-reading', { listing }, READING)) }),
  }
}
