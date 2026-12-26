// ─────────────────────────────────────────────────────────────────────────────
// request — la tache « Demander l'indexation », de bout en bout, sans base ni Chrome
//
// Le magasin et l'indexer sont des doubles : on verifie ce que la tache demande,
// ce qu'elle ecrit, et surtout ce qu'elle NE fait PAS apres un quota ou une
// verification de securite de Google.
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it, vi } from 'vitest'
import type { IndexRequestOutcome, PageRequestUpdate } from '@/src/core/domain/indexing/request'
import { requestIndexingForAllSites, type IndexRequestDeps } from './request'
import type { IndexRequestSession, IndexRequestStore, RequestPage, RequestSite } from './request-store'
import type { IndexRequestAnswer } from './requester'

const NOW = new Date('2026-12-05T09:00:00Z') // 10:00 a Paris

function page(site: string, slug: string): RequestPage {
  return {
    id: `${site}:${slug}`,
    url: `https://${site}/${slug}/`,
    inspection_link: `https://search.google.com/search-console/inspect?resource_id=sc-domain:${site}&id=${slug}`,
  }
}

interface World {
  session?: IndexRequestSession
  sites: RequestSite[]
  pages: Record<string, RequestPage[]>
  requestedToday?: Record<string, string[]>
  answers: Record<string, IndexRequestOutcome>
  /** Pages supprimees ou en noindex. */
  closed?: string[]
  failOn?: string
}

function setup(world: World) {
  const saved: Array<[string, PageRequestUpdate]> = []
  const paused: Array<[string, string]> = []
  const blocked: string[] = []
  const asked: string[] = []
  const opened: string[] = []
  const pauses: number[] = []

  const store: IndexRequestStore = {
    session: async () => world.session ?? { status: 'ok', detail: null, changed_at: '2026-12-01T00:00:00Z' },
    blockSession: async (status) => { blocked.push(status) },
    resumeSession: async () => {},
    listSites: async () => world.sites,
    requestedSince: async (siteId) => world.requestedToday?.[siteId] ?? [],
    listCandidates: async (siteId, _now, limit) => {
      if (siteId === world.failOn) throw new Error('page_indexing illisible : boom')
      return (world.pages[siteId] ?? []).slice(0, limit)
    },
    savePage: async (id, update) => { saved.push([id, update]) },
    pauseSite: async (siteId, until) => { paused.push([siteId, until.toISOString()]) },
  }
  const deps: IndexRequestDeps = {
    store,
    requester: {
      request: async (link): Promise<IndexRequestAnswer> => {
        asked.push(link)
        const slug = new URL(link).searchParams.get('id') ?? ''
        return { outcome: world.answers[slug] ?? 'requested', detail: null }
      },
    },
    isClosed: async (url) => { opened.push(url); return world.closed?.includes(url) ?? false },
    now: () => NOW,
    pause: async (ms) => { pauses.push(ms) },
    random: () => 0.5,
  }
  return { deps, saved, paused, blocked, asked, opened, pauses }
}

const site = (id: string): RequestSite => ({ siteId: id, property: `sc-domain:${id}`, pausedUntil: null })

describe('requestIndexingForAllSites', () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})

  it('sans INDEXER_URL ni INDEXER_TOKEN : desactivee, rien n est lu', async () => {
    const { deps } = setup({ sites: [site('a.fr')], pages: {}, answers: {} })
    const listSites = vi.spyOn(deps.store, 'listSites')

    const report = await requestIndexingForAllSites({ ...deps, requester: null })

    expect(report).toMatchObject({ status: 'skipped', skipReason: 'not_configured' })
    expect(listSites).not.toHaveBeenCalled()
  })

  it('session bloquee : aucune demande tant que personne ne s est reconnecte', async () => {
    const { deps, asked } = setup({
      session: { status: 'challenge', detail: 'captcha', changed_at: '2026-12-04T10:00:00Z' },
      sites: [site('a.fr')], pages: { 'a.fr': [page('a.fr', 'p1')] }, answers: {},
    })

    const report = await requestIndexingForAllSites(deps)

    expect(report).toMatchObject({ status: 'skipped', skipReason: 'session_blocked' })
    expect(asked).toEqual([])
  })

  it('une seule demande par site et par passage, la page notee pour 14 jours', async () => {
    const { deps, asked, saved } = setup({
      sites: [site('a.fr')], pages: { 'a.fr': [page('a.fr', 'p1'), page('a.fr', 'p2')] }, answers: {},
    })

    const report = await requestIndexingForAllSites(deps)

    expect(asked).toHaveLength(1)
    expect(report.sites[0].requested).toEqual(['https://a.fr/p1/'])
    expect(saved).toEqual([['a.fr:p1', {
      index_request_outcome: 'requested',
      index_requested_at: '2026-12-05T09:00:00.000Z',
      next_index_request_at: '2026-12-19T09:00:00.000Z',
    }]])
  })

  it('trois demandes deja faites aujourd hui : le site attend demain', async () => {
    const { deps, asked } = setup({
      sites: [site('a.fr')], pages: { 'a.fr': [page('a.fr', 'p1')] }, answers: {},
      requestedToday: { 'a.fr': ['2026-12-04T23:10:00Z', '2026-12-05T07:00:00Z', '2026-12-05T08:00:00Z'] },
    })

    const report = await requestIndexingForAllSites(deps)

    expect(report.sites[0].skipped).toBe('daily_cap')
    expect(asked).toEqual([])
  })

  it('un site en pause de quota est saute, les autres continuent', async () => {
    const { deps, asked } = setup({
      sites: [{ ...site('a.fr'), pausedUntil: '2026-12-05T20:00:00Z' }, site('b.fr')],
      pages: { 'a.fr': [page('a.fr', 'p1')], 'b.fr': [page('b.fr', 'p1')] }, answers: {},
    })

    const report = await requestIndexingForAllSites(deps)

    expect(report.sites.map((s) => s.skipped)).toEqual(['paused', null])
    expect(asked).toEqual([page('b.fr', 'p1').inspection_link])
  })

  it('pas de bouton sur la premiere page : la suivante est essayee, les deux sont notees', async () => {
    const { deps, saved } = setup({
      sites: [site('a.fr')], pages: { 'a.fr': [page('a.fr', 'p1'), page('a.fr', 'p2')] }, answers: { p1: 'not_offered' },
    })

    const report = await requestIndexingForAllSites(deps)

    expect(report.sites[0].requested).toEqual(['https://a.fr/p2/'])
    expect(saved.map(([id, update]) => [id, update.index_request_outcome])).toEqual([['a.fr:p1', 'not_offered'], ['a.fr:p2', 'requested']])
  })

  it('une page supprimee ou en noindex n est pas demandee : la suivante prend sa place, sans pause', async () => {
    const { deps, asked, saved, pauses } = setup({
      sites: [site('a.fr')], pages: { 'a.fr': [page('a.fr', 'panier'), page('a.fr', 'p2')] }, answers: {},
      closed: ['https://a.fr/panier/'],
    })

    const report = await requestIndexingForAllSites(deps)

    expect(asked).toEqual([page('a.fr', 'p2').inspection_link])
    expect(pauses).toEqual([])
    expect(report.sites[0]).toMatchObject({ requested: ['https://a.fr/p2/'], closed: ['https://a.fr/panier/'] })
    expect(saved[0]).toEqual(['a.fr:panier', { index_request_outcome: 'not_offered', next_index_request_at: '2026-12-19T09:00:00.000Z' }])
  })

  it('beaucoup de pages supprimees : la premiere bonne page est quand meme trouvee', async () => {
    const gone = Array.from({ length: 12 }, (_, index) => page('a.fr', `x${index}`))
    const { deps, asked } = setup({
      sites: [site('a.fr')], pages: { 'a.fr': [...gone, page('a.fr', 'bonne')] }, answers: {}, closed: gone.map(({ url }) => url),
    })

    await requestIndexingForAllSites(deps)

    expect(asked).toEqual([page('a.fr', 'bonne').inspection_link])
  })

  it('trois essais au plus par site et par passage, et aucune page ouverte apres', async () => {
    const pages = ['p1', 'p2', 'p3', 'p4', 'p5'].map((slug) => page('a.fr', slug))
    const { deps, asked, opened } = setup({
      sites: [site('a.fr')], pages: { 'a.fr': pages }, answers: { p1: 'not_offered', p2: 'not_offered', p3: 'failed' },
    })

    await requestIndexingForAllSites(deps)

    expect(asked).toHaveLength(3)
    expect(opened).toHaveLength(3)
  })

  it('quota : le site est mis en pause 24 h, la page n est pas touchee, le site suivant continue', async () => {
    const { deps, saved, paused, asked } = setup({
      sites: [site('a.fr'), site('b.fr')],
      pages: { 'a.fr': [page('a.fr', 'p1'), page('a.fr', 'p2')], 'b.fr': [page('b.fr', 'p1')] },
      answers: { p1: 'requested' },
    })
    deps.requester = {
      request: async (link) => {
        asked.push(link)
        return { outcome: link.includes('a.fr') ? 'quota' : 'requested', detail: 'Quota exceeded' }
      },
    }

    const report = await requestIndexingForAllSites(deps)

    expect(paused).toEqual([['a.fr', '2026-12-06T09:00:00.000Z']])
    expect(saved.map(([id]) => id)).toEqual(['b.fr:p1'])
    expect(asked).toHaveLength(2)
    expect(report.status).toBe('done')
  })

  it('verification de securite : tout s arrete, plus aucune demande sur aucun site', async () => {
    const { deps, saved, blocked, asked } = setup({
      sites: [site('a.fr'), site('b.fr')],
      pages: { 'a.fr': [page('a.fr', 'p1')], 'b.fr': [page('b.fr', 'p1')] },
      answers: { p1: 'challenge' },
    })

    const report = await requestIndexingForAllSites(deps)

    expect(report.status).toBe('stopped')
    expect(report.stoppedBy).toMatchObject({ url: 'https://a.fr/p1/', outcome: 'challenge' })
    expect(blocked).toEqual(['challenge'])
    expect(asked).toHaveLength(1)
    expect(saved).toEqual([])
  })

  it('session perdue : meme arret', async () => {
    const { deps, blocked } = setup({
      sites: [site('a.fr')], pages: { 'a.fr': [page('a.fr', 'p1')] }, answers: { p1: 'login_required' },
    })

    const report = await requestIndexingForAllSites(deps)

    expect(report.status).toBe('stopped')
    expect(blocked).toEqual(['login_required'])
  })

  it('une pause de 20 a 45 secondes entre deux demandes, aucune avant la premiere', async () => {
    const { deps, pauses } = setup({
      sites: [site('a.fr'), site('b.fr'), site('c.fr')],
      pages: { 'a.fr': [page('a.fr', 'p1')], 'b.fr': [page('b.fr', 'p1')], 'c.fr': [page('c.fr', 'p1')] },
      answers: {},
    })

    await requestIndexingForAllSites(deps)

    expect(pauses).toEqual([32_500, 32_500])
  })

  it('un site illisible n empeche pas les autres', async () => {
    const { deps, asked } = setup({
      sites: [site('a.fr'), site('b.fr')], pages: { 'b.fr': [page('b.fr', 'p1')] }, answers: {}, failOn: 'a.fr',
    })

    const report = await requestIndexingForAllSites(deps)

    expect(report.sites[0].error).toContain('boom')
    expect(asked).toEqual([page('b.fr', 'p1').inspection_link])
  })

  it('session illisible : echec dit, aucune demande', async () => {
    const { deps, asked } = setup({ sites: [site('a.fr')], pages: { 'a.fr': [page('a.fr', 'p1')] }, answers: {} })
    deps.store.session = async () => { throw new Error('index_request_session illisible') }

    const report = await requestIndexingForAllSites(deps)

    expect(report).toMatchObject({ status: 'failed', error: 'index_request_session illisible' })
    expect(asked).toEqual([])
  })
})
