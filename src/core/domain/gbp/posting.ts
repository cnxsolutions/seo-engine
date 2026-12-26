// ─────────────────────────────────────────────────────────────────────────────
// The posts of a Google profile: what to say, what is refused, what became of it (F3) — Pure
// docs/cadrage-fiches-google.md, R5
// ─────────────────────────────────────────────────────────────────────────────

import { contentTokens, cosineSimilarityOfTokens } from '@/src/core/domain/text/text-utils'
import { parisTime } from '@/src/core/domain/keywords/queue'

/** What the server's Chrome read of a post (indexer/src/post-screen.ts, compared by its contract test). */
export interface OnlinePost {
  id: string
  text: string
  state: 'online' | 'pending' | 'refused'
}

/** Google's own ceiling (compared by the contract test). */
export const MAX_POST_LENGTH = 1_500

// ─── What the next post is about ─────────────────────────────────────────────

/** In the order they are taken the first time: a new page is news, the season is not. */
export const POST_ANGLES = ['nouvelle-page', 'service', 'faq', 'avis', 'zone', 'saison'] as const

export type PostAngle = (typeof POST_ANGLES)[number]

/** The option used the longest ago; one never used comes first, in the order given. `used`: newest first. */
export function leastRecent<T>(options: readonly T[], used: ReadonlyArray<T | null>): T | null {
  const age = (option: T) => {
    const index = used.indexOf(option)
    return index === -1 ? Infinity : index
  }
  return options.reduce<T | null>((best, option) => (best === null || age(option) > age(best) ? option : best), null)
}

// ─── What a written post may not say ─────────────────────────────────────────

/** Each one is something the profile already says better, or that nobody gave: it would be invented. */
export type PostProblem = 'empty' | 'too_long' | 'length' | 'phone' | 'link' | 'price' | 'rating' | 'figure' | 'quote' | 'hashtag' | 'alike'

/** Read in full without a click, on a phone. */
export const POST_TARGET = { min: 200, max: 700 } as const
const POST_TOLERANCE = 150

const FORBIDDEN: ReadonlyArray<[PostProblem, RegExp]> = [
  ['phone', /(?:^|\D)(?:\+33|0)[\s.-]?[1-9](?:[\s.-]?\d{2}){4}(?!\d)/],
  ['link', /https?:\/\/|www\.|\b[a-z0-9-]+\.(?:fr|com|net|org|be)\b/i],
  ['price', /\d[\d\s.,]*(?:€|euros?\b)/i],
  ['rating', /\d(?:[.,]\d)?\s*(?:\/|sur)\s*5\b|\d\s*étoiles?|\d+\s+avis\b/i],
  ['figure', /\d+(?:[.,]\d+)?\s*%/],
  ['quote', /[«"“][^»"”]{15,}[»"”]/],
  ['hashtag', /(?:^|\s)#\p{L}/u],
]

/** Past this many posts, nobody notices any more. */
const COMPARED_POSTS = 12
/** Lower than for a page: two short texts of one business share its name, its town and its trade. */
const TOO_ALIKE = 0.75

/** `past`: what the profile already says, newest first, the owner's own posts included. */
export function postProblems(text: string, past: readonly string[]): PostProblem[] {
  const written = text.trim()
  if (!written) return ['empty']
  const problems = FORBIDDEN.filter(([, pattern]) => pattern.test(written)).map(([problem]) => problem)
  if (written.length > MAX_POST_LENGTH) problems.unshift('too_long')
  else if (written.length < POST_TARGET.min - POST_TOLERANCE || written.length > POST_TARGET.max + POST_TOLERANCE) problems.unshift('length')
  const tokens = contentTokens(written)
  if (past.slice(0, COMPARED_POSTS).some((other) => cosineSimilarityOfTokens(tokens, contentTokens(other)) >= TOO_ALIKE)) problems.push('alike')
  return problems
}

/** The owner answers for what he writes: only what Google would refuse stops him. */
export const ownerProblems = (text: string): PostProblem[] => (!text.trim() ? ['empty'] : text.trim().length > MAX_POST_LENGTH ? ['too_long'] : [])

/** Two texts that say the same with the same words, whatever the order: the mark of a post in base. */
export function fingerprintSummary(summary: string): string {
  const joined = contentTokens(summary).sort().join(' ')
  let hash = 5381
  for (let index = 0; index < joined.length; index++) hash = ((hash << 5) + hash) ^ joined.charCodeAt(index)
  return (hash >>> 0).toString(16).padStart(8, '0')
}

// ─── When one is written, when one may leave ─────────────────────────────────

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/** Counted in days, not in hours: a pass that ran a minute early must not skip a day. */
export function isPostDue(everyDays: number, lastPublishedAt: string | null, now: Date): boolean {
  return !lastPublishedAt || daysBetween(parisTime(new Date(lastPublishedAt)).day, parisTime(now).day) >= everyDays
}

/** Two a week and per profile, whoever pressed the button (R5). */
export const MAX_POSTS_PER_WEEK = 2
const WEEK_MS = 7 * 86_400_000

export const isWeekFull = (publishedAts: ReadonlyArray<string | null>, now: Date): boolean =>
  publishedAts.filter((at) => at !== null && now.getTime() - Date.parse(at) < WEEK_MS).length >= MAX_POSTS_PER_WEEK

/** When the posts are written and sent, in minutes of the Paris day: the server's Chrome is free then. The scheduler and the screens follow them. */
export const POSTING_PASSES: readonly number[] = [9 * 60 + 30, 16 * 60 + 45]

// ─── What became of one ──────────────────────────────────────────────────────

/** Sent for longer than this without an answer: a deploy cut it, and nobody knows. */
export const SENDING_LOST_AFTER_MS = 10 * 60 * 1000
/** Google lists a post within seconds. An hour later, one that is not there never left. */
const LISTED_WITHIN_MS = 60 * 60 * 1000

export interface Sending {
  status: string
  sending_at: string | null
}

/** Nobody knows yet whether it is online: the list is read again before anything else leaves (R5). */
export const isInDoubt = ({ status, sending_at: at }: Sending, now: Date): boolean =>
  status === 'incertain' || (status === 'publishing' && (at === null || now.getTime() - Date.parse(at) >= SENDING_LOST_AFTER_MS))

/** Where a profile's posting stands: one post at a time, the one on its way before the others. Until it is settled, nothing else is written. */
export function openPost<T extends { source: string; status: string }>(posts: readonly T[]): T | null {
  const ours = posts.filter(({ source }) => source === 'engine')
  const first = (...statuses: string[]) => ours.find(({ status }) => statuses.includes(status))
  return first('publishing', 'incertain') ?? first('generated') ?? first('failed') ?? null
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

/** The list may cut a long text: its beginning is enough, provided there is enough of it. */
export function samePost(text: string, shown: string): boolean {
  const [ours, theirs] = [squash(text), squash(shown).replace(/\s*(?:…|\.\.\.)$/, '')]
  return ours === theirs || (theirs.length >= 80 && ours.startsWith(theirs))
}

/** `waiting`: Google holds it, and has not shown it yet. */
export type PostVerdict = 'published' | 'waiting' | 'refused' | 'unknown' | 'absent' | 'not_sent'

export function verdictOf({ text, sentAt, posts, now }: { text: string; sentAt: string | null; posts: readonly OnlinePost[]; now: Date }): { verdict: Exclude<PostVerdict, 'not_sent'>; id: string | null } {
  const found = posts.find((post) => samePost(text, post.text))
  if (found) return { verdict: found.state === 'online' ? 'published' : found.state === 'pending' ? 'waiting' : 'refused', id: found.id }
  const old = sentAt === null || now.getTime() - Date.parse(sentAt) >= LISTED_WITHIN_MS
  return { verdict: old ? 'absent' : 'unknown', id: null }
}
