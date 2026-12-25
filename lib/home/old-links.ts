// ─────────────────────────────────────────────────────────────────────────────
// The links the home page answered to when it was a dashboard (UX-R6)
// SEO Engine
// ─────────────────────────────────────────────────────────────────────────────

import { resolvePeriod } from '@/app/api/dashboard/metrics'

type Search = Record<string, string | string[] | undefined>

const single = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)

/** Where an old link leads now, or null for the home page. An unknown site falls back to it: a shared link never dead-ends. */
export async function oldHomeLink(search: Search, siteIds: () => Promise<string[]>): Promise<string | null> {
  const site = single(search.site)
  const days = single(search.days)
  if (single(search.tab) === 'performance') return site ? `/analytics?site=${encodeURIComponent(site)}` : '/analytics'
  if (site && (await siteIds()).includes(site)) return `/sites/${site}/performances?vue=production&days=${resolvePeriod(days)}`
  return days ? `/dashboard/production?days=${resolvePeriod(days)}` : null
}
