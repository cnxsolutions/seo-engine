// ─────────────────────────────────────────────────────────────────────────────
// The `indexer` container, seen from the engine
// SEO Engine - One call: « click Demander l'indexation on this inspection link ».
// ─────────────────────────────────────────────────────────────────────────────
//
// Chrome and the owner's Google session live in their own container, on the
// Docker network only (no published port). It exposes ONE action, not the
// browser: a leaked token lets someone request indexing, never drive a Chrome
// signed in to the owner's Google account.
//
// Without INDEXER_URL and INDEXER_TOKEN the feature is off: the job says so in
// one line and does nothing.

import { z } from 'zod'
import { INDEX_REQUEST_OUTCOMES, type IndexRequestOutcome } from '@/src/core/domain/indexing/request'

/** Google runs a live test before answering: usually 15 s, a few minutes at worst. */
const REQUEST_TIMEOUT_MS = 6 * 60 * 1000

/** The only links sent: Google's own inspection screen, as the URL Inspection API returns it. */
const INSPECTION_LINK = /^https:\/\/search\.google\.com\/search-console\/inspect\?/

export interface IndexRequestAnswer {
  outcome: IndexRequestOutcome
  /** What Google showed, or why the indexer could not tell: for the logs and the screen. */
  detail: string | null
}

export interface IndexRequester {
  request(inspectionLink: string): Promise<IndexRequestAnswer>
}

const ANSWER = z.object({
  outcome: z.enum(INDEX_REQUEST_OUTCOMES as [IndexRequestOutcome, ...IndexRequestOutcome[]]),
  detail: z.string().max(2000).nullable(),
})

/** Only INDEXER_URL and INDEXER_TOKEN are read from it. */
export function indexerFromEnv(env: Readonly<Record<string, string | undefined>> = process.env, fetchImpl: typeof fetch = fetch): IndexRequester | null {
  const base = env.INDEXER_URL?.trim().replace(/\/+$/, '')
  const token = env.INDEXER_TOKEN?.trim()
  if (!base || !token) return null

  return {
    async request(inspectionLink) {
      if (!INSPECTION_LINK.test(inspectionLink)) {
        return { outcome: 'not_offered', detail: 'Lien d’inspection inattendu : seule la page de Search Console est ouverte.' }
      }
      try {
        const response = await fetchImpl(`${base}/request-indexing`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ link: inspectionLink }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        })
        if (!response.ok) return { outcome: 'failed', detail: `indexer : HTTP ${response.status}` }
        const answer = ANSWER.safeParse(await response.json())
        return answer.success ? answer.data : { outcome: 'failed', detail: 'indexer : réponse illisible' }
      } catch (error) {
        return { outcome: 'failed', detail: `indexer injoignable : ${error instanceof Error ? error.message : String(error)}` }
      }
    },
  }
}
