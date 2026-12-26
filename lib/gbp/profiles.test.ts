import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ListedProfile, ProfileReading } from '@/src/core/domain/gbp/profile'
import type { ProfileBrowser } from './browser'
import type { Profile } from './profile-store'
import { readDueProfiles, readProfile, refreshProfiles, type ProfileDeps } from './profiles'

/** Saturday 26 December 2026, 9:00 in Paris. */
const NOW = new Date('2026-12-26T08:00:00Z')
const LISTED: ListedProfile = { listing: '1234567890', feature: '9876543210', name: 'Plomberie Martin', address: null, verified: true }
const READING: ProfileReading = {
  rating: 5, reviewCount: 0, reviews: [], period: null, views: null, interactions: null, calls: null, directions: null, websiteClicks: null, months: [], searches: [], searchesTotal: null,
}
const profile = (id: string, overrides: Partial<Profile> = {}): Profile => ({
  id, site_id: `site-${id}`, listing: `listing-${id}`, business_name: 'Plomberie Martin', address_line: null, verified: true, listed_at: '',
  last_synced_at: null, read_tried_at: null, read_outcome: null, read_detail: null, posting: 'off', posting_every_days: 7, ...overrides,
})

function setUp({ linked = [], blocked = false, off = false }: { linked?: Profile[]; blocked?: boolean; off?: boolean } = {}) {
  const store = { saveListed: vi.fn(async () => {}), linked: vi.fn(async () => linked), storeReading: vi.fn(async () => {}), noteFailure: vi.fn(async () => {}) }
  const browser = {
    list: vi.fn<ProfileBrowser['list']>(async () => ({ outcome: 'ok', detail: null, profiles: [LISTED] })),
    read: vi.fn<ProfileBrowser['read']>(async () => ({ outcome: 'ok', detail: null, reading: READING })),
  }
  const blockSession = vi.fn(async () => {})
  const pause = vi.fn(async () => {})
  const deps: ProfileDeps = {
    store, browser: off ? null : browser, now: () => NOW, pause,
    session: { session: async () => ({ status: blocked ? 'login_required' : 'ok', detail: null, changed_at: '' }), blockSession },
  }
  return { deps, store, browser, blockSession, pause }
}

beforeEach(() => {
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {})
})

describe('the list of the account', () => {
  it('is kept once read', async () => {
    const { deps, store } = setUp()
    expect(await refreshProfiles(deps)).toBe('ok')
    expect(store.saveListed).toHaveBeenCalledWith([LISTED], NOW)
  })

  it('opens nothing without a Chrome, nor while Google waits for someone', async () => {
    const off = setUp({ off: true })
    expect(await refreshProfiles(off.deps)).toBe('off')
    const blocked = setUp({ blocked: true })
    expect(await refreshProfiles(blocked.deps)).toBe('stopped')
    expect(blocked.browser.list).not.toHaveBeenCalled()
  })

  it('stops every action of Chrome when Google asks to sign in', async () => {
    const { deps, store, browser, blockSession } = setUp()
    browser.list.mockResolvedValue({ outcome: 'login_required', detail: 'écran de connexion', profiles: [] })
    expect(await refreshProfiles(deps)).toBe('login_required')
    expect(blockSession).toHaveBeenCalledWith('login_required', 'écran de connexion', NOW)
    expect(store.saveListed).not.toHaveBeenCalled()
  })
})

describe('one reading', () => {
  it('is kept under its day in Paris', async () => {
    const { deps, store } = setUp()
    expect(await readProfile(profile('a'), deps)).toBe('ok')
    expect(store.storeReading).toHaveBeenCalledWith('a', '2026-12-26', READING, NOW)
  })

  it('keeps the earlier figures and notes why when it fails', async () => {
    const { deps, store, browser, blockSession } = setUp()
    browser.read.mockResolvedValue({ outcome: 'no_access', detail: 'accès refusé', reading: null })
    expect(await readProfile(profile('a'), deps)).toBe('no_access')
    expect(store.storeReading).not.toHaveBeenCalled()
    expect(store.noteFailure).toHaveBeenCalledWith('a', 'no_access', 'accès refusé', NOW)
    expect(blockSession).not.toHaveBeenCalled()
  })

  it('does not count as tried when Chrome was taken', async () => {
    const { deps, store, browser } = setUp()
    browser.read.mockResolvedValue({ outcome: 'busy', detail: null, reading: null })
    expect(await readProfile(profile('a'), deps)).toBe('busy')
    expect(store.noteFailure).not.toHaveBeenCalled()
  })

  it('calls an « ok » without a reading a failure', async () => {
    const { deps, store, browser } = setUp()
    browser.read.mockResolvedValue({ outcome: 'ok', detail: null, reading: null })
    expect(await readProfile(profile('a'), deps)).toBe('failed')
    expect(store.noteFailure).toHaveBeenCalledWith('a', 'failed', null, NOW)
  })
})

describe('the morning pass', () => {
  it('reads what this week has not read, one after the other', async () => {
    const { deps, browser, pause } = setUp({ linked: [profile('a'), profile('b', { last_synced_at: '2026-12-22T08:00:00Z' }), profile('c', { last_synced_at: '2026-12-15T08:00:00Z' })] })
    expect(await readDueProfiles(deps)).toEqual({ status: 'done', read: 2, failed: 0 })
    expect(browser.read.mock.calls).toEqual([['listing-a'], ['listing-c']])
    expect(pause).toHaveBeenCalledTimes(1)
  })

  it('opens nothing when every profile is read', async () => {
    const { deps, browser } = setUp({ linked: [profile('a', { last_synced_at: '2026-12-22T08:00:00Z' })] })
    expect(await readDueProfiles(deps)).toEqual({ status: 'done', read: 0, failed: 0 })
    expect(browser.list).not.toHaveBeenCalled()
  })

  it('goes on after a profile that fails, even when the base refuses it', async () => {
    const { deps, store, browser } = setUp({ linked: [profile('a'), profile('b'), profile('c')] })
    browser.read.mockResolvedValueOnce({ outcome: 'failed', detail: 'x', reading: null })
    store.storeReading.mockRejectedValueOnce(new Error('base'))
    expect(await readDueProfiles(deps)).toEqual({ status: 'done', read: 1, failed: 2 })
  })

  it('reads no other profile once Google asks for someone', async () => {
    const { deps, browser } = setUp({ linked: [profile('a'), profile('b')] })
    browser.read.mockResolvedValue({ outcome: 'challenge', detail: null, reading: null })
    expect(await readDueProfiles(deps)).toEqual({ status: 'stopped', read: 0, failed: 1 })
    expect(browser.read).toHaveBeenCalledTimes(1)
  })
})
