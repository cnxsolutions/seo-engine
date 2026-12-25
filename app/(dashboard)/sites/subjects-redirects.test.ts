// The addresses « Sujets » took over (U3): a bookmark or an old e-mail still opens it, on the same campaign.

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  redirect: (address: string) => { throw new Error(`redirect ${address}`) },
  notFound: () => { throw new Error('not found') },
}))
vi.mock('@/lib/db', () => ({ getCampaignByIdSafe: vi.fn() }))

import { getCampaignByIdSafe } from '@/lib/db'
import CampaignKeywords from '../strategy/[id]/mots-cles/page'
import SiteKeywords from './[id]/mots-cles/page'
import SiteHome from './[id]/page'
import SiteStrategy from './[id]/strategie/page'

const CAMPAIGN = '5a789f5c-0599-49fd-98ee-1681ba10593b'

type Page = typeof SiteHome
const open = (page: Page, id: string, search: Record<string, string> = {}) =>
  page({ params: Promise.resolve({ id }), searchParams: Promise.resolve(search) })

beforeEach(() => vi.mocked(getCampaignByIdSafe).mockReset())

describe('the addresses « Sujets » took over', () => {
  it.each([['the site', SiteHome], ['its « Stratégie » tab', SiteStrategy], ['its « Mots-clés » tab', SiteKeywords]])(
    '%s keeps its query',
    async (_name, page) => {
      await expect(open(page, 'site-1')).rejects.toThrow(/^redirect \/sites\/site-1\/sujets$/)
      await expect(open(page, 'site-1', { campagne: CAMPAIGN })).rejects.toThrow(`redirect /sites/site-1/sujets?campagne=${CAMPAIGN}`)
    },
  )

  it('the keywords of a campaign open the tab of its site, on that campaign', async () => {
    vi.mocked(getCampaignByIdSafe).mockResolvedValue({ site_id: 'site-1' } as Awaited<ReturnType<typeof getCampaignByIdSafe>>)
    await expect(open(CampaignKeywords, CAMPAIGN)).rejects.toThrow(`redirect /sites/site-1/sujets?campagne=${CAMPAIGN}`)
  })

  it('an unknown campaign, or an id that is none, is not found', async () => {
    vi.mocked(getCampaignByIdSafe).mockResolvedValue(null)
    await expect(open(CampaignKeywords, CAMPAIGN)).rejects.toThrow('not found')
    await expect(open(CampaignKeywords, 'mosquee')).rejects.toThrow('not found')
    expect(getCampaignByIdSafe).toHaveBeenCalledTimes(1)
  })
})
