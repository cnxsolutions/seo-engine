import { describe, expect, it, vi } from 'vitest'
import { buildTracking, type TrackedPage } from '@/lib/google/tracking'
import type { PageIndexingRow } from '@/lib/indexing/store'
import type { IndexState } from '@/src/core/domain/indexing/status'
import { countResults, filterResults, knownPages, pageResults, readResultFilter, resultsHref, resultsTitle } from './state'

vi.mock('@/lib/supabase', () => ({ createServiceClient: () => { throw new Error('no database in tests') } }))

const NOW = new Date('2026-12-25T20:00:00Z')
const LAST_DATA = '2026-12-22'
const DAY = 86_400_000

/** A page as the tracking reads it: the verdict is never written by hand here. */
function tracked(id: string, daysLive: number, shown?: { position: number; impressions?: number; clicks?: number; query?: string }): TrackedPage {
  const pageUrl = `https://exemple.fr/${id}`
  return buildTracking({
    generations: [{ id, title: id, focusKeyword: 'devis toiture', pageUrl, publishedAt: new Date(NOW.getTime() - daysLive * DAY) }],
    rows: shown
      ? [{ date: LAST_DATA, page_url: pageUrl, query: shown.query ?? 'devis toiture', clicks: shown.clicks ?? 0, impressions: shown.impressions ?? 10, position: shown.position }]
      : [],
    lastDataDate: LAST_DATA,
    now: NOW,
    brands: ['exemple'],
  }).pages[0]
}

const row = (state: IndexState, over: Partial<PageIndexingRow> = {}): PageIndexingRow => ({
  id: 'row', site_id: 'site', url: 'https://exemple.fr/a', url_key: 'exemple.fr/a', generation_id: 'a', priority: 0, state,
  verdict: null, coverage_state: null, indexing_state: null, robots_txt_state: null, page_fetch_state: null, google_canonical: null,
  user_canonical: null, inspection_link: null, last_crawl_at: null, inspected_at: null, next_check_at: '2026-12-30T04:00:00Z', miss_streak: 0,
  resubmit_count: 0, last_resubmitted_at: null, last_error: null, index_requested_at: null, index_request_outcome: null, next_index_request_at: null,
  ...over,
})

const judge = (page: TrackedPage, known?: PageIndexingRow) =>
  pageResults({ pages: [page], known: new Map(known ? [[page.generationId, known]] : []) }, NOW)[0]

describe('the verdict of a page', () => {
  it('is the one of the tracking, whatever Google knows of the page', () => {
    for (const page of [tracked('a', 5), tracked('a', 30), tracked('a', 90), tracked('a', 40, { position: 3 }), tracked('a', 40, { position: 12 }), tracked('a', 40, { position: 60 })]) {
      for (const state of ['indexed', 'not_discovered', 'crawled_not_indexed', 'blocked', 'fetch_error', 'canonical_elsewhere', 'unchecked'] as const) {
        expect(judge(page, row(state)).page).toBe(page)
      }
    }
  })

  it('leads to the action of the tracking when Google can show the page', () => {
    const near = tracked('a', 40, { position: 12 })
    expect(judge(near, row('indexed'))).toMatchObject({ group: 'act', sentence: near.interpretation.explanation, action: near.interpretation.action })
    expect(judge(tracked('a', 40, { position: 3 }), row('indexed')).group).toBe('good')
    expect(judge(tracked('a', 10, { position: 45 }), row('indexed')).group).toBe('wait')
  })

  it('gives way to what stops Google: better links do not repair a broken page', () => {
    const far = tracked('a', 140, { position: 45 })
    expect(judge(far, row('fetch_error', { page_fetch_state: 'REDIRECT_ERROR' }))).toMatchObject({
      group: 'act',
      sentence: 'Son adresse renvoie vers une autre, et ce renvoi est cassé.',
      action: 'Faites pointer l’adresse directement vers la page finale.',
    })
  })
})

describe('a page Google never showed', () => {
  it('has nothing to do while the tool tells Google about it', () => {
    expect(judge(tracked('a', 20), row('not_discovered', { index_requested_at: '2026-12-21T09:00:00Z' }))).toMatchObject({
      group: 'wait',
      sentence: 'En ligne depuis 20 jours, Google ne l’a pas encore lue.',
      action: 'Rien à faire : l’outil l’a signalée à Google le 21 décembre.',
    })
  })

  it('needs a link once two months have passed without Google reading it', () => {
    const result = judge(tracked('a', 70), row('not_discovered', { index_requested_at: '2026-12-21T09:00:00Z' }))
    expect(result.group).toBe('act')
    expect(result.action).toBe('Faites un lien vers elle depuis une page visitée du site. L’outil l’a déjà signalée à Google le 21 décembre.')
  })

  it('is to be repaired at once when it keeps Google out: announcing it again changes nothing', () => {
    const refused = judge(tracked('a', 5), row('not_discovered', { index_request_outcome: 'not_offered' }))
    expect(refused).toMatchObject({ group: 'act', sentence: 'Google ne l’a pas lue, et n’accepte pas qu’on la lui signale.' })
    expect(refused.action).toContain('corrigez-la')
  })

  it('questions its subject only when Google knows it', () => {
    expect(judge(tracked('a', 70), row('indexed'))).toMatchObject({ group: 'act', action: expect.stringContaining('Son sujet n’amène personne') })
    expect(judge(tracked('a', 30), row('indexed'))).toMatchObject({ group: 'wait', sentence: expect.stringContaining('Google la connaît') })
    expect(judge(tracked('a', 70))).toMatchObject({ group: 'wait', action: 'Rien à faire : l’outil vérifie chaque nuit à 5 h si Google la connaît.' })
  })

  it('is to be worked on when Google read it and left it out, after its first month', () => {
    expect(judge(tracked('a', 12), row('crawled_not_indexed')).group).toBe('wait')
    expect(judge(tracked('a', 40), row('crawled_not_indexed'))).toMatchObject({ group: 'act', action: expect.stringContaining('Étoffez-la') })
  })
})

describe('the list', () => {
  const pages = [
    tracked('young', 3), tracked('winning', 40, { position: 2 }), tracked('far', 40, { position: 50 }),
    tracked('near-few', 40, { position: 14, impressions: 5 }), tracked('near-many', 40, { position: 14, impressions: 90 }), tracked('broken', 40),
  ]
  const results = pageResults({ pages, known: new Map([['broken', row('blocked')]]) }, NOW)
  const ids = (list: typeof results) => list.map(({ page }) => page.generationId)

  it('puts first what nobody can see, then what pays off soonest', () => {
    expect(ids(results)).toEqual(['broken', 'near-many', 'near-few', 'far', 'winning', 'young'])
  })

  it('counts what it shows', () => {
    expect(countResults(results)).toEqual({ toutes: 6, 'a-reprendre': 4, 'en-attente': 1, 'ca-marche': 1 })
    expect(ids(filterResults(results, 'ca-marche'))).toEqual(['winning'])
    expect(readResultFilter('constructor')).toBe('toutes')
  })

  it('writes an address without its empty parts', () => {
    expect(resultsHref('s1')).toBe('/sites/s1/resultats')
    expect(resultsHref('s1', { etat: undefined, page: 2 })).toBe('/sites/s1/resultats?page=2')
  })
})

describe('the figures', () => {
  const title = (impressions: number, clicks: number, lastDataDate: string | null = LAST_DATA) => resultsTitle({ lastDataDate, totals: { impressions, clicks } })

  it('say what the site brings, and never turn an absence of measure into zero', () => {
    expect(title(1387, 2)).toBe('Google vous a amené 2 visites en 28 jours')
    expect(title(128, 0)).toBe('Google montre vos pages, personne ne clique encore')
    expect(title(0, 0)).toBe('Google ne montre pas encore vos pages')
    expect(title(0, 0, null)).toBe('Google ne mesure encore rien ici')
  })

  it('count every page of the site, and what the others wait for', () => {
    const none = { unchecked: 0, indexed: 0, not_discovered: 0, crawled_not_indexed: 0, blocked: 0, fetch_error: 0, canonical_elsewhere: 0 }
    expect(knownPages({ ...none, indexed: 36, not_discovered: 321, crawled_not_indexed: 83, blocked: 2, unchecked: 4 }))
      .toEqual({ known: 36, total: 446, hint: '2 à corriger, 404 pas encore, 4 à vérifier' })
    expect(knownPages({ ...none, indexed: 3 })).toEqual({ known: 3, total: 3, hint: 'toutes' })
    expect(knownPages(none)).toEqual({ known: 0, total: 0, hint: 'aucune page vérifiée' })
  })
})
