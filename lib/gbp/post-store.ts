// ─────────────────────────────────────────────────────────────────────────────
// The posts of the Google profiles, in base (migrations 019 and 049)
// SEO Engine - Supabase adapter of lib/gbp/posting.ts and of its screen.
// ─────────────────────────────────────────────────────────────────────────────
//
// Every read THROWS. A status only moves from the one it was read in: two clicks,
// or a click and the pass, never send the same post twice (R5).

import { createServiceClient } from '@/lib/supabase'
import { fingerprintSummary, type OnlinePost, type PostAngle } from '@/src/core/domain/gbp/posting'
import type { Profile } from './profile-store'

export type PostStatus = 'generated' | 'publishing' | 'published' | 'failed' | 'incertain' | 'discarded'

export interface Post {
  id: string
  /** `remote`: written by the owner on Google, known so as not to repeat it. */
  source: 'engine' | 'remote'
  angle: PostAngle | null
  summary: string
  cta_url: string | null
  status: PostStatus
  /** What stopped the last sending, in the words of lib/gbp/posts-state.ts. */
  remote_state: string | null
  error_message: string | null
  approved_at: string | null
  sending_at: string | null
  published_at: string | null
  created_at: string
}

export interface NewPost {
  angle: PostAngle
  summary: string
  link: string
  generationId: string | null
  model: string
  approvedAt: string | null
}

export type PostingProfile = Pick<Profile, 'id' | 'site_id' | 'listing' | 'business_name' | 'address_line' | 'verified' | 'posting' | 'posting_every_days'>

/** The port the posting depends on; the Supabase implementation is below. */
export interface PostStore {
  /** The profiles linked to a site. */
  linked(): Promise<PostingProfile[]>
  /** The last fifty, newest first, those set aside included: the next one must not say the same. */
  postsOf(profileId: string): Promise<Post[]>
  add(profile: Pick<PostingProfile, 'id' | 'site_id'>, post: NewPost): Promise<void>
  /** Takes the sending for oneself, with the text as it is then; null when the post moved, or when another one of the profile is on its way. */
  claimSending(postId: string, now: Date): Promise<Pick<Post, 'summary' | 'cta_url'> | null>
  settle(postId: string, change: Partial<Pick<Post, 'status' | 'remote_state' | 'error_message' | 'approved_at' | 'published_at'>> & { remote_name?: string }): Promise<void>
  /** The posts Google shows and that the tool did not write. */
  mirror(profile: Pick<PostingProfile, 'id' | 'site_id'>, posts: readonly OnlinePost[]): Promise<void>
}

const PROFILE_COLUMNS = 'id, site_id, listing, business_name, address_line, verified, posting, posting_every_days'
const POST_COLUMNS = 'id, source, angle, summary, cta_url, status, remote_state, error_message, approved_at, sending_at, published_at, created_at'
const SHOWN_POSTS = 50

function fail(what: string, message: string): never {
  throw new Error(`posts de la fiche : ${what} (${message})`)
}

const posts = () => createServiceClient().from('gbp_posts')
const profiles = () => createServiceClient().from('gbp_profiles')

export const supabasePostStore: PostStore = {
  async linked() {
    const { data, error } = await profiles().select(PROFILE_COLUMNS).not('site_id', 'is', null).not('listing', 'is', null).order('business_name').overrideTypes<PostingProfile[], { merge: false }>()
    if (error) fail('fiches illisibles', error.message)
    return data ?? []
  },

  async postsOf(profileId) {
    const { data, error } = await posts()
      .select(POST_COLUMNS)
      .eq('profile_id', profileId)
      .order('created_at', { ascending: false })
      .limit(SHOWN_POSTS)
      .overrideTypes<Post[], { merge: false }>()
    if (error) fail('illisibles', error.message)
    return data ?? []
  },

  async add({ id, site_id: site }, { angle, summary, link, generationId, model, approvedAt }) {
    const { error } = await posts().insert({
      site_id: site, profile_id: id, source: 'engine', status: 'generated', angle, summary, summary_fingerprint: fingerprintSummary(summary),
      cta_action_type: 'LEARN_MORE', cta_url: link, linked_generation_id: generationId, ai_model: model, approved_at: approvedAt,
    })
    if (error) fail('non enregistré', error.message)
  },

  async claimSending(postId, now) {
    const { data, error } = await posts()
      .update({ status: 'publishing', sending_at: now.toISOString(), approved_at: now.toISOString(), remote_state: null, error_message: null })
      .eq('id', postId)
      .in('status', ['generated', 'failed'])
      .select('summary, cta_url')
      .overrideTypes<Array<Pick<Post, 'summary' | 'cta_url'>>, { merge: false }>()
    if (error?.code === '23505') return null
    if (error) fail('envoi non pris', error.message)
    return data?.[0] ?? null
  },

  async settle(postId, change) {
    const { error } = await posts().update({ ...change, ...(change.error_message && { error_message: change.error_message.slice(0, 500) }) }).eq('id', postId)
    if (error) fail('état non enregistré', error.message)
  },

  async mirror({ id, site_id: site }, online) {
    if (online.length === 0) return
    const { data, error } = await posts().select('remote_name, summary_fingerprint').eq('profile_id', id).overrideTypes<Array<{ remote_name: string | null; summary_fingerprint: string }>, { merge: false }>()
    if (error) fail('illisibles', error.message)
    const names = new Set((data ?? []).map(({ remote_name: name }) => name))
    const marks = new Set((data ?? []).map(({ summary_fingerprint: mark }) => mark))
    const unknown = online
      .map((post) => ({ ...post, mark: fingerprintSummary(post.text) }))
      .filter(({ id: number, mark, state }) => state === 'online' && !names.has(number) && !marks.has(mark))
      .map(({ id: number, text, mark }) => ({ site_id: site, profile_id: id, source: 'remote', status: 'published', summary: text, summary_fingerprint: mark, remote_name: number }))
    if (unknown.length === 0) return
    const { error: refused } = await posts().insert(unknown)
    // Read twice at once: the other reading kept them.
    if (refused && refused.code !== '23505') fail('posts de Google non enregistrés', refused.message)
  },
}

/** The posts of several profiles that are not settled: neither online, nor set aside. */
export async function unsettledPosts(profileIds: readonly string[]): Promise<Array<Post & { profile_id: string }>> {
  const { data, error } = await posts()
    .select(`${POST_COLUMNS}, profile_id`)
    .in('profile_id', [...profileIds])
    .eq('source', 'engine')
    .in('status', ['generated', 'publishing', 'incertain', 'failed'])
    .order('created_at', { ascending: false })
    .overrideTypes<Array<Post & { profile_id: string }>, { merge: false }>()
  if (error) fail('illisibles', error.message)
  return data ?? []
}

// ─── Gestures of the screen ──────────────────────────────────────────────────

/** Only a post that is not on its way: false when it moved meanwhile. */
export async function changePost(siteId: string, postId: string, change: { summary: string } | { status: 'discarded' }): Promise<boolean> {
  const values = 'summary' in change ? { summary: change.summary, summary_fingerprint: fingerprintSummary(change.summary) } : change
  const { data, error } = await posts().update(values).eq('id', postId).eq('site_id', siteId).eq('source', 'engine').in('status', ['generated', 'failed']).select('id')
  if (error) fail('non modifié', error.message)
  return (data ?? []).length > 0
}

export type Posting = Profile['posting']

/** Leaving « automatique » takes back the approval of what has not left yet. */
export async function savePosting(profileId: string, posting: Posting, everyDays: number): Promise<void> {
  const { error } = await profiles().update({ posting, posting_every_days: everyDays }).eq('id', profileId)
  if (error) fail('réglage non enregistré', error.message)
  if (posting === 'auto') return
  const { error: kept } = await posts().update({ approved_at: null }).eq('profile_id', profileId).eq('status', 'generated')
  if (kept) fail('accord non retiré', kept.message)
}
