import { describe, expect, it } from 'vitest'
import { PLANNER_PASSES, parisTime, queuePlaces, upcomingPass } from './queue'

/** Friday 25 December 2026, 12:40 in Paris: four passes left today. */
const NOW = new Date('2026-12-25T11:40:00Z')
const time = (day: string, hour: number, minute: number) => ({ day, minutes: hour * 60 + minute })

describe('PLANNER_PASSES', () => {
  it('stays away from the indexing requests, which use the same Chrome', () => {
    // 0 to 20 minutes late, then 8 minutes at worst for a search.
    const indexing = [10 * 60, 14 * 60, 17 * 60 + 30]
    for (const pass of PLANNER_PASSES) {
      for (const start of indexing) expect(pass + 28 <= start || pass >= start + 40).toBe(true)
    }
    expect([...PLANNER_PASSES].sort((a, b) => a - b)).toEqual(PLANNER_PASSES)
  })
})

describe('parisTime', () => {
  it('reads the day and the hour of Paris, in winter and in summer', () => {
    expect(parisTime(new Date('2026-12-25T23:30:00Z'))).toEqual(time('2026-12-26', 0, 30))
    expect(parisTime(new Date('2026-07-01T22:10:00Z'))).toEqual(time('2026-07-02', 0, 10))
  })
})

describe('upcomingPass', () => {
  it('goes through what is left of the day, then the next days', () => {
    expect(upcomingPass(1, NOW)).toEqual(time('2026-12-25', 12, 50))
    expect(upcomingPass(4, NOW)).toEqual(time('2026-12-25', 21, 20))
    expect(upcomingPass(5, NOW)).toEqual(time('2026-12-26', 8, 20))
    expect(upcomingPass(11, NOW)).toEqual(time('2026-12-27', 8, 20))
  })

  it('leaves out a pass that has begun, and turns the year', () => {
    expect(upcomingPass(1, new Date('2026-12-25T11:50:00Z'))).toEqual(time('2026-12-25', 15, 20))
    expect(upcomingPass(1, new Date('2026-12-31T21:00:00Z'))).toEqual(time('2027-01-01', 8, 20))
  })
})

describe('queuePlaces', () => {
  it('puts a campaign behind the one that is ready before it, with its own date', () => {
    const places = queuePlaces(
      [{ id: 'second', run_ids: ['shared', 'c', 'd'] }, { id: 'first', run_ids: ['done', 'a', 'shared'] }],
      ['a', 'shared', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'],
      NOW
    )
    expect(places.get('first')).toEqual({ rank: 1, ready: time('2026-12-25', 15, 50) })
    // Fifth in the queue: the first pass of tomorrow, and the sorting after it.
    expect(places.get('second')).toEqual({ rank: 2, ready: time('2026-12-26', 8, 50) })
  })

  it('counts the searches of nobody too: they take a pass', () => {
    expect(queuePlaces([{ id: 'r', run_ids: ['b'] }], ['alone', 'b'], NOW).get('r')?.ready).toEqual(time('2026-12-25', 15, 50))
  })

  it('has no date for a research whose last search is being asked', () => {
    expect(queuePlaces([{ id: 'r', run_ids: ['running'] }], ['other'], NOW).get('r')).toEqual({ rank: 1, ready: null })
  })
})
