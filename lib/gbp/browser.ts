// ─────────────────────────────────────────────────────────────────────────────
// The Google profiles, their posts and Google Maps, through the server's Chrome (F1 to F3, P9a)
// SEO Engine - No Google API: the `indexer` container opens the owner's screens.
// ─────────────────────────────────────────────────────────────────────────────
//
// Same container, same token and same lock as « Demander l'indexation »
// (lib/indexing/requester.ts): it exposes actions, never the browser. Without
// INDEXER_URL and INDEXER_TOKEN the feature is off.

import { z } from 'zod'
import { PROFILE_OUTCOMES, type ListedProfile, type ProfileOutcome, type ProfileReading } from '@/src/core/domain/gbp/profile'
import type { OnlinePost } from '@/src/core/domain/gbp/posting'
import { MAPS_OUTCOMES, type MapsOutcome, type Point, type Position } from '@/src/core/domain/gbp/ranking'
import type { Place } from '@/src/core/domain/leads/standing'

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

type Env = Readonly<Record<string, string | undefined>>
type Ask = <T extends { outcome: string }>(path: string, body: object, schema: z.ZodType<T>) => Promise<T | { outcome: 'busy' | 'failed'; detail: string }>

/** Only INDEXER_URL and INDEXER_TOKEN are read from it; null when the feature is off. */
function indexerFromEnv(env: Env, fetchImpl: typeof fetch): Ask | null {
  const base = env.INDEXER_URL?.trim().replace(/\/+$/, '')
  const token = env.INDEXER_TOKEN?.trim()
  if (!base || !token) return null

  return async (path, body, schema) => {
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
}

export function profileBrowserFromEnv(env: Env = process.env, fetchImpl: typeof fetch = fetch): ProfileBrowser | null {
  const ask = indexerFromEnv(env, fetchImpl)
  return ask && {
    list: async () => ({ profiles: [], ...(await ask('/profiles', {}, LIST)) }),
    read: async (listing) => ({ reading: null, ...(await ask('/profile-reading', { listing }, READING)) }),
  }
}

// ─── Google Maps, signed out (F2) ────────────────────────────────────────────

export type MapsBrowserOutcome = MapsOutcome | 'busy'

export interface MapsBrowser {
  /** The centre of a town. */
  point(place: string): Promise<{ outcome: MapsBrowserOutcome; detail: string | null; point: Point | null }>
  /** Two keywords at most; what was read before a stop is given with it. */
  positions(keywords: readonly string[], point: Point, feature: string): Promise<{ outcome: MapsBrowserOutcome; detail: string | null; positions: Position[] }>
}

const mapsAnswerOf = <T extends z.ZodRawShape>(shape: T) =>
  z.object({ outcome: z.enum(MAPS_OUTCOMES as [MapsOutcome, ...MapsOutcome[]]), detail: z.string().max(2_000).nullable(), ...shape })

const POINT = mapsAnswerOf({ point: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullable() })

const POSITIONS = mapsAnswerOf({
  positions: z
    .array(
      z
        .object({
          keyword: z.string().min(1).max(200),
          outcome: z.enum(['found', 'absent', 'unreadable']),
          rank: z.number().int().positive().nullable(),
          read: count,
          leaders: z.array(z.string().max(200)).max(3),
        })
        .refine(({ outcome, rank }) => (outcome === 'found') === (rank !== null)),
    )
    .max(10),
})

export function mapsBrowserFromEnv(env: Env = process.env, fetchImpl: typeof fetch = fetch): MapsBrowser | null {
  const ask = indexerFromEnv(env, fetchImpl)
  return ask && {
    point: async (place) => ({ point: null, ...(await ask('/map-point', { place }, POINT)) }),
    positions: async (keywords, point, feature) => ({ positions: [], ...(await ask('/map-positions', { keywords, point, feature }, POSITIONS)) }),
  }
}

// ─── Whoever Maps shows for a search (P9a) ───────────────────────────────────

export interface PlaceFinder {
  /** The establishments in their order, adverts left out. `unreadable`: nothing was read, which is not « none ». */
  search(query: string): Promise<{ outcome: MapsBrowserOutcome | 'unreadable'; detail: string | null; places: Place[] }>
}

const PLACES = z.object({
  outcome: z.enum([...MAPS_OUTCOMES, 'unreadable']),
  detail: z.string().max(2_000).nullable(),
  places: z
    .array(z.object({
      feature: digits, name: z.string().max(200), rating: z.number().min(0).max(5).nullable(), reviews: count.nullable(),
      website: z.url({ protocol: /^https?$/ }).max(2_000).nullable(), phone: z.string().regex(/^0\d{9}$/).nullable(),
    }))
    .max(200),
})

export function placeFinderFromEnv(env: Env = process.env, fetchImpl: typeof fetch = fetch): PlaceFinder | null {
  const ask = indexerFromEnv(env, fetchImpl)
  return ask && { search: async (query) => ({ places: [], ...(await ask('/map-search', { query }, PLACES)) }) }
}

// ─── The posts of a profile (F3) ─────────────────────────────────────────────

export interface PostsAnswer {
  outcome: BrowserOutcome
  detail: string | null
  posts: OnlinePost[]
}

export interface PostBrowser {
  posts(listing: string): Promise<PostsAnswer>
  /** `clicked`: it may be online, whatever the outcome says (R5). */
  publish(listing: string, draft: { text: string; link: string }): Promise<PostsAnswer & { clicked: boolean }>
}

const ONLINE_POSTS = z.array(z.object({ id: digits, text: z.string().min(1).max(5_000), state: z.enum(['online', 'pending', 'refused']) })).max(200)
const POSTS = answerOf({ posts: ONLINE_POSTS })
const PUBLISHED = answerOf({ posts: ONLINE_POSTS, clicked: z.boolean() })

export function postBrowserFromEnv(env: Env = process.env, fetchImpl: typeof fetch = fetch): PostBrowser | null {
  const ask = indexerFromEnv(env, fetchImpl)
  return ask && {
    posts: async (listing) => ({ posts: [], ...(await ask('/posts', { listing }, POSTS)) }),
    publish: async (listing, draft) => {
      const answer = await ask('/post-publish', { listing, ...draft }, PUBLISHED)
      // No answer is not « nothing happened »: only a Chrome that was taken never opened the form.
      return { posts: [], clicked: answer.outcome !== 'busy', ...answer }
    },
  }
}
