// ─────────────────────────────────────────────────────────────────────────────
// The screens that showed every site at once (U6, docs/cadrage-ux.md § 2)
//
// Everything about a site is in the site: /analytics, /calendar, /generate,
// /publish, /schema and /strategy show nothing of their own any more. A link
// that names a site opens the tab that took the screen over; any other opens the
// home page. An unknown site is one of the others: an old link never dead-ends.
// ─────────────────────────────────────────────────────────────────────────────

import { redirect } from 'next/navigation'
import { listDashboardSites } from '@/app/api/dashboard/metrics'
import { appendSearch, siteTabHref, type SiteTabSlug } from '@/components/site-tabs'

type Search = Record<string, string | string[] | undefined>

/** The page of such an address. `query` is what the tab needs to open on the same thing. */
export function oldScreen(tab: SiteTabSlug, query: Record<string, string> = {}) {
  return async function OldScreen({ searchParams }: { searchParams: Promise<Search> }): Promise<never> {
    const { site } = await searchParams
    const id = Array.isArray(site) ? site[0] : site
    redirect(id && (await exists(id)) ? appendSearch(siteTabHref(id, tab), query) : '/dashboard')
  }
}

/** An unreadable base counts as an unknown site: the home page is the one that says so. */
async function exists(id: string): Promise<boolean> {
  try {
    return (await listDashboardSites()).some((site) => site.id === id)
  } catch (error) {
    console.warn('[old-screen] sites illisibles :', error instanceof Error ? error.message : error)
    return false
  }
}
