import { cache } from 'react'
import { latestMeasure, profileOfSite, reviewsOf, type Measure, type Profile, type Review } from '@/lib/gbp/profile-store'

export type SiteProfile =
  | { state: 'none' }
  | { state: 'unreadable' }
  | { state: 'unread'; profile: Profile }
  | { state: 'read'; profile: Profile; measure: Measure; reviews: Review[] }

/** The profile of a site with its last reading, once per request: the card and the door ask the same thing. */
export const loadSiteProfile = cache(async (siteId: string): Promise<SiteProfile> => {
  try {
    const profile = await profileOfSite(siteId)
    if (!profile) return { state: 'none' }
    const measure = await latestMeasure(profile.id)
    if (!measure) return { state: 'unread', profile }
    return { state: 'read', profile, measure, reviews: await reviewsOf(profile.id, measure.measured_on) }
  } catch (error) {
    console.error('[résultats] fiche Google :', error instanceof Error ? error.message : error)
    return { state: 'unreadable' }
  }
})
