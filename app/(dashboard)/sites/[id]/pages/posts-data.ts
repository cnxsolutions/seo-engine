import { cache } from 'react'
import { supabasePostStore, type Post, type PostingProfile } from '@/lib/gbp/post-store'

export type SitePosts = { state: 'none' } | { state: 'unreadable' } | { state: 'read'; profile: PostingProfile; posts: Post[] }

/** The posts of the profile of a site, once per request. */
export const loadSitePosts = cache(async (siteId: string): Promise<SitePosts> => {
  try {
    const profile = (await supabasePostStore.linked()).find(({ site_id: site }) => site === siteId)
    return profile ? { state: 'read', profile, posts: await supabasePostStore.postsOf(profile.id) } : { state: 'none' }
  } catch (error) {
    console.error('[pages] posts de la fiche :', error instanceof Error ? error.message : error)
    return { state: 'unreadable' }
  }
})
