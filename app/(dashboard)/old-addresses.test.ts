// The screens U6 took away (docs/cadrage-ux.md § 2): a bookmark, or the link of an old e-mail, still opens what replaced
// them. The addresses inside a site have theirs in sites/{subjects,pages,results}-redirects.test.ts.

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  redirect: (address: string) => { throw new Error(`redirect ${address}`) },
}))
vi.mock('@/app/api/dashboard/metrics', () => ({ listDashboardSites: vi.fn() }))

import { listDashboardSites } from '@/app/api/dashboard/metrics'
import Analytics from './analytics/page'
import Analyze from './analyze/page'
import Calendar from './calendar/page'
import Campaigns from './campaigns/page'
import NewCampaign from './campaigns/new/page'
import Generate from './generate/page'
import Publish from './publish/page'
import Schema from './schema/page'
import SiteSchema from './schema/[siteId]/page'
import Sites from './sites/page'
import SiteRequests from './sites/[id]/demandes/page'
import EditSite from './sites/[id]/edit/page'
import SiteGoogle from './sites/[id]/google/page'
import Strategy from './strategy/page'

type Search = Record<string, string | string[]>
const open = async (page: typeof Analytics, search: Search = {}) => page({ searchParams: Promise.resolve(search) })
const to = (address: string) => new Error(`redirect ${address}`)

beforeEach(() => {
  vi.mocked(listDashboardSites).mockReset().mockResolvedValue([{ id: 's1' }] as Awaited<ReturnType<typeof listDashboardSites>>)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe.each([
  ['/analytics', Analytics, '/sites/s1/resultats'],
  ['/calendar', Calendar, '/sites/s1/pages?vue=calendrier'],
  ['/generate', Generate, '/sites/s1/pages'],
  ['/publish', Publish, '/sites/s1/pages'],
  ['/schema', Schema, '/sites/s1/reglages'],
  ['/strategy', Strategy, '/sites/s1/sujets'],
])('%s, which showed every site at once', (_address, page, tab) => {
  it('opens the home page, without reading the sites', async () => {
    await expect(open(page)).rejects.toThrow(to('/dashboard'))
    expect(listDashboardSites).not.toHaveBeenCalled()
  })

  it('opens the tab of the site it names', async () => {
    await expect(open(page, { site: 's1' })).rejects.toThrow(to(tab))
    await expect(open(page, { site: ['s1', 's2'] })).rejects.toThrow(to(tab))
  })

  it('never dead-ends on a deleted site or an unreadable base', async () => {
    await expect(open(page, { site: 'gone' })).rejects.toThrow(to('/dashboard'))
    vi.mocked(listDashboardSites).mockRejectedValue(new Error('timeout'))
    await expect(open(page, { site: 's1' })).rejects.toThrow(to('/dashboard'))
  })
})

describe('the other addresses that are gone', () => {
  it.each([
    ['the list of sites', Sites, '/dashboard'],
    ['the list of campaigns', Campaigns, '/dashboard'],
    ['a new campaign', NewCampaign, '/strategy/new'],
    ['the analysis of a site', Analyze, '/strategy/new'],
  ])('%s', (_name, page, address) => {
    expect(page).toThrow(to(address))
  })

  const inSite = (page: typeof EditSite, search: Search = {}) => page({ params: Promise.resolve({ id: 's1' }), searchParams: Promise.resolve(search) })
  it.each([
    ['the form of a site', EditSite, {}, '/sites/s1/reglages'],
    ['its Google connection keeps the verdict of the last action', SiteGoogle, { gsc: 'success', rows: '12' }, '/sites/s1/reglages?gsc=success&rows=12'],
    ['its requests', SiteRequests, {}, '/demandes?site=s1'],
    ['its requests keep their view and page, never another site', SiteRequests, { vue: 'toutes', page: '2', site: 's2' }, '/demandes?vue=toutes&page=2&site=s1'],
  ])('%s', async (_name, page, search, address) => {
    await expect(inSite(page, search as Search)).rejects.toThrow(to(address))
  })

  it('the content types of a WordPress', async () => {
    await expect(SiteSchema({ params: Promise.resolve({ siteId: 's1' }) })).rejects.toThrow(to('/sites/s1/reglages'))
  })
})
