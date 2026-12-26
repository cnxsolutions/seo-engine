import { describe, expect, it } from 'vitest'
import { isDueThisWeek, measureOf, measureWeek, wantsAPerson, type ProfileReading } from './profile'

/** Saturday 26 December 2026, 9:00 in Paris; the Tuesday before is the 22nd. */
const SATURDAY = new Date('2026-12-26T08:00:00Z')

describe('the week of a profile', () => {
  it('opens on Tuesday, in Paris', () => {
    expect(measureWeek(SATURDAY)).toBe('2026-12-22')
    expect(measureWeek(new Date('2026-12-22T08:00:00Z'))).toBe('2026-12-22')
    expect(measureWeek(new Date('2026-12-21T08:00:00Z'))).toBe('2026-12-15')
    // 23:30 UTC on Monday is already Tuesday in Paris.
    expect(measureWeek(new Date('2026-12-21T23:30:00Z'))).toBe('2026-12-22')
  })

  it('reads a profile once a week, and catches up a day missed', () => {
    expect(isDueThisWeek(null, null, SATURDAY)).toBe(true)
    expect(isDueThisWeek('2026-12-22T08:00:00Z', '2026-12-22T08:00:00Z', SATURDAY)).toBe(false)
    expect(isDueThisWeek('2026-12-21T08:00:00Z', '2026-12-25T08:00:00Z', SATURDAY)).toBe(true)
  })

  it('never tries twice in a day', () => {
    expect(isDueThisWeek(null, '2026-12-26T06:00:00Z', SATURDAY)).toBe(false)
  })
})

describe('what is kept of a reading', () => {
  const READING: ProfileReading = {
    rating: 4.5, reviewCount: 86, reviews: [], period: { from: '2026-07', to: '2026-11' },
    views: { value: 7335, change: null }, interactions: { value: 3388, change: 17.3 },
    calls: 0, directions: null, websiteClicks: 1770, months: [{ month: '2026-11', interactions: 600 }], searches: [], searchesTotal: null,
  }

  it('ends the period on the last day of its last month', () => {
    expect(measureOf(READING)).toMatchObject({ period_from: '2026-07-01', period_to: '2026-11-30' })
    expect(measureOf({ ...READING, period: { from: '2026-02', to: '2026-02' } })).toMatchObject({ period_to: '2026-02-28' })
  })

  it('leaves empty what Google did not show, and keeps a real zero', () => {
    expect(measureOf(READING)).toMatchObject({ calls: 0, directions: null, views_change: null, searches_total: null })
    expect(measureOf({ ...READING, views: null, interactions: null, period: null })).toMatchObject({ views: null, interactions: null, interactions_change: null, period_from: null, period_to: null })
  })
})

it('stops for a person on a sign-in or a challenge only', () => {
  expect(['login_required', 'challenge'].every(wantsAPerson)).toBe(true)
  expect(['ok', 'failed', 'no_access', 'busy'].some(wantsAPerson)).toBe(false)
})
