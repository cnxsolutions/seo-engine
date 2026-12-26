import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Position } from '@/src/core/domain/gbp/ranking'
import type { MapsBrowser } from './browser'
import type { MapsProfile, PositionStore } from './maps-store'
import { measureDueProfiles, startMeasure, type PositionDeps } from './positions'

/** Tuesday 22 December 2026, 16:00 in Paris. */
const NOW = new Date('2026-12-22T15:00:00Z')
const POINT = { lat: 48.3, lng: 4.07 }
const profile = (id: string, overrides: Partial<MapsProfile> = {}): MapsProfile => ({
  id, site_id: `site-${id}`, business_name: 'Plomberie Martin', feature: '42', address_line: '1 rue Test, 10000 Troyes, France',
  ranked_tried_at: null, ranked_outcome: null, ranked_detail: null, search_area: '10000 Troyes, France', search_lat: POINT.lat, search_lng: POINT.lng, ...overrides,
})
const found = (keyword: string, rank = 4): Position => ({ keyword, outcome: 'found', rank, read: 56, leaders: ['Alpha'] })
const unread = (keyword: string): Position => ({ keyword, outcome: 'unreadable', rank: null, read: 0, leaders: [] })

function setUp({ followed = [], keywords = ['a', 'b', 'c'], free = true, blocked = false, off = false }: { followed?: MapsProfile[]; keywords?: string[]; free?: boolean; blocked?: boolean; off?: boolean } = {}) {
  const store = {
    followed: vi.fn<PositionStore['followed']>(async () => followed),
    trackedKeywords: vi.fn<PositionStore['trackedKeywords']>(async () => keywords.map((keyword) => ({ id: `id-${keyword}`, keyword }))),
    claim: vi.fn<PositionStore['claim']>(async () => free),
    savePoint: vi.fn<PositionStore['savePoint']>(async () => {}),
    savePositions: vi.fn<PositionStore['savePositions']>(async () => {}),
    finish: vi.fn<PositionStore['finish']>(async () => {}),
  }
  const browser = {
    point: vi.fn<MapsBrowser['point']>(async () => ({ outcome: 'ok', detail: null, point: POINT })),
    positions: vi.fn<MapsBrowser['positions']>(async (asked) => ({ outcome: 'ok', detail: null, positions: asked.map((keyword) => found(keyword)) })),
  }
  const deps: PositionDeps = {
    store, browser: off ? null : browser, now: () => NOW, pause: async () => {},
    session: { session: async () => ({ status: blocked ? 'login_required' : 'ok', detail: null, changed_at: '' }) },
  }
  return { deps, store, browser }
}

async function run(deps: PositionDeps, target = profile('a')) {
  const started = await startMeasure(target, deps)
  if ('refusal' in started) throw new Error(`refused: ${started.refusal}`)
  return started.run()
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('starting', () => {
  it('opens nothing without a Chrome, while Google waits for someone, nor twice at once', async () => {
    const off = setUp({ off: true })
    expect(await startMeasure(profile('a'), off.deps)).toEqual({ refusal: 'off' })
    const blocked = setUp({ blocked: true })
    expect(await startMeasure(profile('a'), blocked.deps)).toEqual({ refusal: 'stopped' })
    expect(blocked.store.claim).not.toHaveBeenCalled()
    const taken = setUp({ free: false })
    expect(await startMeasure(profile('a'), taken.deps)).toEqual({ refusal: 'running' })
    expect(taken.browser.positions).not.toHaveBeenCalled()
  })
})

describe('one measure', () => {
  it('asks two keywords at a time and keeps each answer as it comes, under its day in Paris', async () => {
    const { deps, store, browser } = setUp()
    expect(await run(deps)).toBe('ok')
    expect(browser.positions.mock.calls).toEqual([[['a', 'b'], POINT, '42'], [['c'], POINT, '42']])
    expect(store.savePositions.mock.calls).toEqual([
      ['2026-12-22', [{ ...found('a'), keywordId: 'id-a' }, { ...found('b'), keywordId: 'id-b' }]],
      ['2026-12-22', [{ ...found('c'), keywordId: 'id-c' }]],
    ])
    expect(store.finish).toHaveBeenCalledWith('a', 'ok', null)
  })

  it('finds the centre of the town once, and keeps it', async () => {
    const { deps, store, browser } = setUp()
    expect(await run(deps, profile('a', { search_area: null, search_lat: null, search_lng: null }))).toBe('ok')
    expect(browser.point).toHaveBeenCalledWith('10000 Troyes, France')
    expect(store.savePoint).toHaveBeenCalledWith('a', '10000 Troyes, France', POINT)
    const known = setUp()
    await run(known.deps)
    expect(known.browser.point).not.toHaveBeenCalled()
  })

  it('looks from nowhere when no town is known', async () => {
    const { deps, store, browser } = setUp()
    expect(await run(deps, profile('a', { address_line: null, search_area: null, search_lat: null, search_lng: null }))).toBe('no_town')
    expect(browser.positions).not.toHaveBeenCalled()
    expect(store.finish).toHaveBeenCalledWith('a', 'no_town', null)
  })

  it.each(['challenge', 'busy'] as const)('stops at once on « %s », and keeps what it had', async (outcome) => {
    const { deps, store, browser } = setUp({ keywords: ['a', 'b', 'c', 'd'] })
    browser.positions.mockResolvedValueOnce({ outcome, detail: 'x', positions: [found('a')] })
    expect(await run(deps)).toBe(outcome)
    expect(browser.positions).toHaveBeenCalledTimes(1)
    expect(store.savePositions).toHaveBeenCalledWith('2026-12-22', [{ ...found('a'), keywordId: 'id-a' }])
    expect(store.finish).toHaveBeenCalledWith('a', outcome, 'x')
  })

  it('goes on after two keywords that failed, and says how many were read', async () => {
    const { deps, store, browser } = setUp()
    browser.positions.mockResolvedValueOnce({ outcome: 'failed', detail: 'délai', positions: [] })
    expect(await run(deps)).toBe('ok')
    expect(store.finish).toHaveBeenCalledWith('a', 'ok', '1 mot(s)-clé(s) lu(s) sur 3')
  })

  it('is a failure when no list was read', async () => {
    const { deps, browser } = setUp()
    browser.positions.mockImplementation(async (asked) => ({ outcome: 'ok', detail: null, positions: asked.map(unread) }))
    expect(await run(deps)).toBe('failed')
  })

  it('ignores an answer about something else', async () => {
    const { deps, store, browser } = setUp({ keywords: ['a'] })
    browser.positions.mockResolvedValue({ outcome: 'ok', detail: null, positions: [found('autre')] })
    expect(await run(deps)).toBe('failed')
    expect(store.savePositions).not.toHaveBeenCalled()
  })

  it('never stays « running » when the base breaks in the middle', async () => {
    const { deps, store } = setUp()
    store.savePositions.mockRejectedValue(new Error('base coupée'))
    expect(await run(deps)).toBe('failed')
    expect(store.finish).toHaveBeenCalledWith('a', 'failed', 'base coupée')
  })
})

describe('the weekly pass', () => {
  it('measures the profiles that are due, and only them', async () => {
    const { deps, store } = setUp({ followed: [profile('a'), profile('b', { ranked_outcome: 'ok', ranked_tried_at: '2026-12-22T09:00:00Z' })] })
    expect(await measureDueProfiles(deps)).toEqual({ status: 'done', measured: 1, failed: 0 })
    expect(store.claim.mock.calls.map(([id]) => id)).toEqual(['a'])
  })

  it('leaves the other profiles once Google asked who was there', async () => {
    const { deps, store, browser } = setUp({ followed: [profile('a'), profile('b')] })
    browser.positions.mockResolvedValue({ outcome: 'challenge', detail: 'x', positions: [] })
    expect(await measureDueProfiles(deps)).toEqual({ status: 'stopped', measured: 0, failed: 1 })
    expect(store.claim).toHaveBeenCalledTimes(1)
  })

  it('goes on after a profile that failed', async () => {
    const { deps, browser } = setUp({ followed: [profile('a'), profile('b')], keywords: ['a'] })
    browser.positions.mockResolvedValueOnce({ outcome: 'failed', detail: 'délai', positions: [] })
    expect(await measureDueProfiles(deps)).toEqual({ status: 'done', measured: 1, failed: 1 })
  })

  it('does nothing without a Chrome', async () => {
    const { deps } = setUp({ off: true, followed: [profile('a')] })
    expect(await measureDueProfiles(deps)).toEqual({ status: 'off', measured: 0, failed: 0 })
  })
})
