import { cache } from 'react'
import { followedKeywords, type FollowedKeyword } from '@/lib/gbp/maps-state'
import { keywordsOf, mapsProfileOfSite, measuresOf, type LocalKeyword, type MapsProfile } from '@/lib/gbp/maps-store'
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

export type SiteMaps =
  | { state: 'none' }
  | { state: 'unreadable' }
  | { state: 'read'; profile: MapsProfile; keywords: LocalKeyword[]; followed: FollowedKeyword[] }

/** Three months of weeks: enough for the screen, and for what it compares. */
const HISTORY_DAYS = 100

/** The keywords of a site on Google Maps and their places, once per request. */
export const loadSiteMaps = cache(async (siteId: string): Promise<SiteMaps> => {
  try {
    const profile = await mapsProfileOfSite(siteId)
    if (!profile) return { state: 'none' }
    const keywords = await keywordsOf(profile.id)
    const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10)
    const measures = await measuresOf(keywords.filter(({ tracked }) => tracked).map(({ id }) => id), since)
    return { state: 'read', profile, keywords, followed: followedKeywords(keywords, measures) }
  } catch (error) {
    console.error('[résultats] place sur Maps :', error instanceof Error ? error.message : error)
    return { state: 'unreadable' }
  }
})
