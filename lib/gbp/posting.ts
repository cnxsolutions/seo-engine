// ─────────────────────────────────────────────────────────────────────────────
// The posts of the Google profiles: written, approved, sent, seen (F3, POST-1 to POST-3)
// SEO Engine - Called by the scheduler, and by the buttons of « Pages ».
// ─────────────────────────────────────────────────────────────────────────────
//
// A post never leaves twice (R5). It is claimed in base before Chrome opens, the
// list of the profile is read before the form, and « en ligne » is only said of a
// post Google shows. Without a clear answer it stays in doubt, and the list is
// read again before anything else leaves from this profile.

import { supabaseIndexRequestStore, type IndexRequestStore } from '@/lib/indexing/request-store'
import { isInDoubt, isPostDue, isWeekFull, openPost, samePost, verdictOf, type OnlinePost } from '@/src/core/domain/gbp/posting'
import { wantsAPerson } from '@/src/core/domain/gbp/profile'
import { postBrowserFromEnv, type BrowserOutcome, type PostBrowser } from './browser'
import { supabasePostStore, type Post, type PostingProfile, type PostStore } from './post-store'
import { POST_MODEL, readPostFacts, writePostText, type PostFacts, type WrittenPost } from './post-writer'

export interface PostingDeps {
  store: PostStore
  /** `null` when the server's Chrome is not set up: nothing is sent. */
  browser: PostBrowser | null
  session: Pick<IndexRequestStore, 'session' | 'blockSession'>
  facts(profile: PostingProfile & { site_id: string }, now: Date): Promise<PostFacts>
  write(facts: PostFacts, past: readonly Post[], now: Date): Promise<WrittenPost>
  now(): Date
  pause(ms: number): Promise<void>
}

export const defaultPostingDeps = (): PostingDeps => ({
  store: supabasePostStore,
  browser: postBrowserFromEnv(),
  session: supabaseIndexRequestStore,
  facts: readPostFacts,
  write: writePostText,
  now: () => new Date(),
  pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
})

// ─── Writing ─────────────────────────────────────────────────────────────────

/** `waiting`: another one is still to be read, or on its way. */
export type WritingOutcome = 'written' | 'waiting' | 'nothing_to_say' | 'unfit'

export async function writePost(profile: PostingProfile & { site_id: string }, deps: PostingDeps = defaultPostingDeps()): Promise<WritingOutcome> {
  const now = deps.now()
  const past = await deps.store.postsOf(profile.id)
  if (openPost(past)) return 'waiting'
  const written = await deps.write(await deps.facts(profile, now), past, now)
  if ('refusal' in written) return written.refusal
  const { plan: { angle, page }, text } = written
  await deps.store.add(profile, { angle, summary: text, link: page.url, generationId: page.generationId, model: POST_MODEL, approvedAt: profile.posting === 'auto' ? now.toISOString() : null })
  console.log(`[posts] ${profile.id} : un post écrit (${angle})`)
  return 'written'
}

// ─── Sending ─────────────────────────────────────────────────────────────────

/** `doubt`: another post of this profile is on its way, or nobody knows yet; `moved`: this one is no longer waiting. */
export type SendingRefusal = 'off' | 'stopped' | 'unverified' | 'week_full' | 'doubt' | 'moved'
export type SendingOutcome = 'published' | 'refused' | 'in_doubt' | 'not_sent'

async function openBrowser({ browser, session }: PostingDeps): Promise<PostBrowser | 'off' | 'stopped'> {
  if (!browser) return 'off'
  return (await session.session()).status === 'ok' ? browser : 'stopped'
}

/** What the tool put online, newest first. */
const ours = (posts: readonly Post[]) => posts.filter(({ source, status }) => source === 'engine' && status === 'published')

/** Claims the sending, or says why it cannot start. What follows takes a minute: `run` is what is left to do. */
export async function startSending(profile: PostingProfile, postId: string, deps: PostingDeps = defaultPostingDeps()): Promise<{ refusal: SendingRefusal } | { run: () => Promise<SendingOutcome> }> {
  const browser = await openBrowser(deps)
  if (typeof browser === 'string') return { refusal: browser }
  if (!profile.verified) return { refusal: 'unverified' }
  const now = deps.now()
  const posts = await deps.store.postsOf(profile.id)
  const open = openPost(posts)
  if (open && ['publishing', 'incertain'].includes(open.status)) return { refusal: 'doubt' }
  if (!open?.cta_url || open.id !== postId) return { refusal: 'moved' }
  if (isWeekFull(ours(posts).map(({ published_at: at }) => at), now)) return { refusal: 'week_full' }
  const claimed = await deps.store.claimSending(postId, now)
  if (!claimed?.cta_url) return { refusal: 'doubt' }

  const draft = { text: claimed.summary, link: claimed.cta_url }
  return {
    run: async () => {
      try {
        return await send(profile, { id: postId, sentAt: now.toISOString(), draft }, browser, deps)
      } catch (error) {
        // The base or the network broke in the middle: only the list will tell.
        console.error(`[posts] ${postId} : envoi interrompu`, error instanceof Error ? error.message : error)
        await deps.store.settle(postId, { status: 'incertain', remote_state: 'unknown' }).catch(() => undefined)
        return 'in_doubt'
      }
    },
  }
}

interface Claimed {
  id: string
  sentAt: string
  draft: { text: string; link: string }
}

async function send(profile: PostingProfile, post: Claimed, browser: PostBrowser, deps: PostingDeps): Promise<SendingOutcome> {
  // The list first: a post thought lost may be there, and the owner may have said the same by hand.
  const before = await browser.posts(profile.listing)
  await stopIfAsked(before.outcome, before.detail, deps)
  if (before.outcome !== 'ok') return giveBack(post, before.outcome, before.detail, deps)
  await deps.store.mirror(profile, before.posts.filter(({ text }) => !samePost(post.draft.text, text)))
  if (verdictOf({ text: post.draft.text, sentAt: post.sentAt, posts: before.posts, now: deps.now() }).id) return conclude(post, before.posts, null, deps)

  const { outcome, detail, clicked, posts } = await browser.publish(profile.listing, post.draft)
  await stopIfAsked(outcome, detail, deps)
  return clicked ? conclude(post, posts, detail, deps) : giveBack(post, outcome, detail, deps)
}

/** Nothing left. Chrome was taken, or Google wants someone: it leaves by itself later. Anything else waits for a person. */
async function giveBack({ id }: Claimed, outcome: BrowserOutcome, detail: string | null, { store }: PostingDeps): Promise<'not_sent'> {
  const again = outcome === 'busy' || wantsAPerson(outcome)
  await store.settle(id, { status: 'generated', remote_state: outcome, error_message: detail, ...(!again && { approved_at: null }) })
  console.warn(`[posts] ${id} non envoyé : ${outcome}`, detail)
  return 'not_sent'
}

async function conclude({ id, sentAt, draft }: Pick<Claimed, 'id' | 'sentAt' | 'draft'>, posts: readonly OnlinePost[], detail: string | null, { store, now }: PostingDeps): Promise<Exclude<SendingOutcome, 'not_sent'>> {
  const { verdict, id: number } = verdictOf({ text: draft.text, sentAt, posts, now: now() })
  console.log(`[posts] ${id} : ${verdict}`)
  if (verdict === 'published') {
    await store.settle(id, { status: 'published', published_at: sentAt, remote_state: null, error_message: null, ...(number && { remote_name: number }) })
    return 'published'
  }
  if (verdict === 'refused' || verdict === 'absent') {
    await store.settle(id, { status: 'failed', remote_state: verdict, error_message: detail, approved_at: null })
    return 'refused'
  }
  await store.settle(id, { status: 'incertain', remote_state: verdict, error_message: detail })
  return 'in_doubt'
}

async function stopIfAsked(outcome: BrowserOutcome, detail: string | null, { session, now }: PostingDeps): Promise<void> {
  if (!wantsAPerson(outcome)) return
  await session.blockSession(outcome, detail, now())
  console.error(`[posts] ARRÊT : ${outcome}, plus aucune action de Chrome avant reconnexion`, detail)
}

/** « Vérifier »: reads the list, and says what became of the post in doubt. */
export async function settleDoubt(profile: PostingProfile, deps: PostingDeps = defaultPostingDeps()): Promise<SendingOutcome | 'nothing' | Exclude<BrowserOutcome, 'ok'> | 'off' | 'stopped'> {
  const post = openPost(await deps.store.postsOf(profile.id))
  if (!post || !isInDoubt(post, deps.now())) return 'nothing'
  const browser = await openBrowser(deps)
  if (typeof browser === 'string') return browser
  const { outcome, detail, posts } = await browser.posts(profile.listing)
  await stopIfAsked(outcome, detail, deps)
  if (outcome !== 'ok') return outcome
  return conclude({ id: post.id, sentAt: post.sending_at ?? post.created_at, draft: { text: post.summary, link: post.cta_url ?? '' } }, posts, null, deps)
}

// ─── The pass ────────────────────────────────────────────────────────────────

const PAUSE_BETWEEN_PROFILES_MS = 15_000

export interface PostingReport {
  written: number
  sent: number
  notSent: number
}

/** Twice a day: the doubts first, then the posts due, then those approved, one profile at a time. */
export async function runPosting(deps: PostingDeps = defaultPostingDeps()): Promise<PostingReport> {
  const report: PostingReport = { written: 0, sent: 0, notSent: 0 }
  for (const profile of await deps.store.linked()) {
    try {
      await runOne(profile, report, deps)
    } catch (error) {
      console.error(`[posts] ${profile.id} :`, error instanceof Error ? error.message : error)
    }
  }
  if (report.written + report.sent + report.notSent > 0) console.log(`[posts] passage : ${report.written} écrit(s), ${report.sent} en ligne, ${report.notSent} non parti(s)`)
  return report
}

async function runOne(profile: PostingProfile, report: PostingReport, deps: PostingDeps): Promise<void> {
  const now = deps.now()
  let posts = await deps.store.postsOf(profile.id)
  let open = openPost(posts)
  if (open && isInDoubt(open, now)) {
    await settleDoubt(profile, deps)
    posts = await deps.store.postsOf(profile.id)
    open = openPost(posts)
  }
  if (!open && isWriting(profile) && isPostDue(profile.posting_every_days, ours(posts)[0]?.published_at ?? null, now)) {
    if ((await writePost(profile, deps)) === 'written') report.written++
    open = openPost(await deps.store.postsOf(profile.id))
  }
  if (open?.status !== 'generated' || !open.approved_at) return

  const started = await startSending(profile, open.id, deps)
  if ('refusal' in started) return
  const outcome = await started.run()
  if (outcome === 'published') report.sent++
  else report.notSent++
  await deps.pause(PAUSE_BETWEEN_PROFILES_MS)
}

/** A profile Google has not verified shows no post: nothing is written for it. */
const isWriting = (profile: PostingProfile): profile is PostingProfile & { site_id: string } => profile.posting !== 'off' && profile.verified && profile.site_id !== null
