// ─────────────────────────────────────────────────────────────────────────────
// What each published subject brought (M6, MES-1 and MES-2)
// docs/cadrage-mots-cles.md § 3 (MES)
// ─────────────────────────────────────────────────────────────────────────────
//
// A subject became a page; Search Console says what Google did with it. The
// verdict is the one of the site's « Pages publiées » view (trackPage), so that
// the two screens can never disagree on the same page.

import { getGscCoverage, publicationDate } from '@/lib/google/performance'
import { brandForms } from '@/lib/google/query-match'
import { trackPage, TRACKING_PAGE_LIMIT, type TrackingInterpretation, type TrackingMonth } from '@/lib/google/tracking'
import { publishedSubjectPages, searchesOfPages } from './campaign-store'

export interface SubjectResult {
  subjectId: string
  pageUrl: string
  publishedAt: string
  daysLive: number
  months: TrackingMonth[]
  interpretation: TrackingInterpretation
}

export interface CampaignResults {
  /** The last day Search Console reports on; null when it holds nothing for the site. */
  lastDataDate: string | null
  /** The latest pages first, TRACKING_PAGE_LIMIT at most. */
  results: SubjectResult[]
}

/** No data at all reads as « not one day reported yet ». */
const NO_DATA_DAY = '1970-01-01'

export interface CampaignResultsDeps {
  pages: typeof publishedSubjectPages
  searches: typeof searchesOfPages
  coverage: typeof getGscCoverage
}

const defaultDeps: CampaignResultsDeps = { pages: publishedSubjectPages, searches: searchesOfPages, coverage: getGscCoverage }

export async function readCampaignResults(
  campaign: { id: string; site_id: string; site?: { name?: string | null; url?: string | null } | null },
  now: Date,
  deps: CampaignResultsDeps = defaultDeps
): Promise<CampaignResults> {
  const [pages, coverage] = await Promise.all([deps.pages(campaign.id, TRACKING_PAGE_LIMIT), deps.coverage(campaign.site_id)])
  if (!coverage.readable) throw new Error('Search Console illisible en base')
  const searches = await deps.searches(pages.map((page) => page.id))
  const brands = brandForms(campaign.site ?? {})

  return {
    lastDataDate: coverage.lastDate,
    results: pages.flatMap((page) => {
      const publishedAt = publicationDate(page)
      if (!publishedAt) return []
      const tracked = trackPage({
        generation: { id: page.id, title: page.title, focusKeyword: page.focus_keyword, pageUrl: page.published_url, publishedAt },
        rows: searches.get(page.id) ?? [],
        lastDataDate: coverage.lastDate ?? NO_DATA_DAY,
        now,
        brands,
      })
      return [{
        subjectId: page.subject_id,
        pageUrl: tracked.pageUrl,
        publishedAt: tracked.publishedAt,
        daysLive: tracked.daysLive,
        months: tracked.months,
        interpretation: tracked.interpretation,
      }]
    }),
  }
}
