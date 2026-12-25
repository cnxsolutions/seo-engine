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
  const results = site && (await siteIds()).includes(site) ? `/sites/${site}/resultats` : null
  if (single(search.tab) === 'performance') return results
  if (results) return `${results}?vue=ecrites&days=${resolvePeriod(days)}`
  return days ? `/dashboard/production?days=${resolvePeriod(days)}` : null
}
