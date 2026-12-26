import { describe, expect, it } from 'vitest'
import { isMeasureDue, isMeasuring, setbackOf, townName, townOf, trackOf, type Measured } from './ranking'

const measured = (day: string, rank: number | null, overrides: Partial<Measured> = {}): Measured => ({
  measured_on: day, outcome: rank === null ? 'absent' : 'found', rank, results_read: 50, leaders: [], ...overrides,
})
const missed = (day: string) => measured(day, null, { outcome: 'unreadable', results_read: 0 })

describe('the town of an address', () => {
  it.each([
    ['12 rue de la Cité, 10000 Troyes, France', '10000 Troyes, France'],
    ['Bâtiment B, 12 rue X, 1000 Bruxelles', '1000 Bruxelles'],
    ['10000 Troyes', '10000 Troyes'],
  ])('%s → %s', (address, town) => expect(townOf(address)).toBe(town))

  it('is unknown when no town is named: a street number is not one', () => {
    for (const address of [null, '', 'France', '12 rue de la Cité']) expect(townOf(address)).toBeNull()
  })

  it('is said without its postcode', () => {
    expect(townName('10000 Troyes, France')).toBe('Troyes')
    expect(townName('Saint-Étienne')).toBe('Saint-Étienne')
  })
})

describe('once a week', () => {
  // 22 December 2026 is a Tuesday; the pass runs at 16:00 in Paris.
  const at = (day: string) => new Date(`${day}T15:00:00Z`)
  const tried = (day: string | null, outcome: string | null) => ({ ranked_tried_at: day && `${day}T15:01:00Z`, ranked_outcome: outcome })

  it('is due when never measured, then from Tuesday', () => {
    expect(isMeasureDue(tried(null, null), at('2026-12-26'))).toBe(true)
    expect(isMeasureDue(tried('2026-12-22', 'ok'), at('2026-12-28'))).toBe(false)
    expect(isMeasureDue(tried('2026-12-22', 'ok'), at('2026-12-29'))).toBe(true)
  })

  it('is tried again the next day when it failed, not twice in a day', () => {
    expect(isMeasureDue(tried('2026-12-22', 'failed'), at('2026-12-22'))).toBe(false)
    expect(isMeasureDue(tried('2026-12-22', 'failed'), at('2026-12-23'))).toBe(true)
    expect(isMeasureDue(tried('2026-12-22', 'running'), at('2026-12-23'))).toBe(true)
  })

  it('waits for the next Tuesday once Google asked who was there', () => {
    expect(isMeasureDue(tried('2026-12-22', 'challenge'), at('2026-12-23'))).toBe(false)
    expect(isMeasureDue(tried('2026-12-22', 'challenge'), at('2026-12-28'))).toBe(false)
    expect(isMeasureDue(tried('2026-12-22', 'challenge'), at('2026-12-29'))).toBe(true)
  })

  it('a measure cut by a deploy does not run for ever', () => {
    const running = { ranked_outcome: 'running', ranked_tried_at: '2026-12-22T15:00:00Z' }
    expect(isMeasuring(running, new Date('2026-12-22T15:11:00Z'))).toBe(true)
    expect(isMeasuring(running, new Date('2026-12-22T15:13:00Z'))).toBe(false)
    expect(isMeasuring({ ...running, ranked_outcome: 'ok' }, new Date('2026-12-22T15:01:00Z'))).toBe(false)
  })
})

describe('two weeks compared', () => {
  const movement = (now: number | null, before: number | null) => trackOf([measured('2026-12-22', now), measured('2026-12-15', before)]).movement

  it('says what the week changed', () => {
    expect(movement(4, 7)).toEqual({ kind: 'up', places: 3 })
    expect(movement(7, 4)).toEqual({ kind: 'down', places: 3 })
    expect(movement(4, 4)).toEqual({ kind: 'same' })
    expect(movement(48, null)).toEqual({ kind: 'entered' })
    expect(movement(null, 12)).toEqual({ kind: 'left', from: 12 })
    expect(movement(null, null)).toEqual({ kind: 'still-absent' })
    expect(trackOf([measured('2026-12-22', 4)]).movement).toEqual({ kind: 'first' })
  })

  it('a measure by hand on Thursday is compared with last week, not with Tuesday', () => {
    const track = trackOf([measured('2026-12-24', 5), measured('2026-12-22', 5), measured('2026-12-15', 9)])
    expect(track.previous?.measured_on).toBe('2026-12-15')
    expect(track.movement).toEqual({ kind: 'up', places: 4 })
  })

  it('without a week of distance, the measure before still says something', () => {
    expect(trackOf([measured('2026-12-24', 5), measured('2026-12-22', 6)]).movement).toEqual({ kind: 'up', places: 1 })
  })

  it('what could not be read is neither a place nor a loss', () => {
    const track = trackOf([missed('2026-12-29'), measured('2026-12-22', 4), missed('2026-12-15'), measured('2026-12-08', 6)])
    expect(track).toMatchObject({ latest: { measured_on: '2026-12-22' }, movement: { kind: 'up', places: 2 }, stale: true })
    expect(trackOf([missed('2026-12-22')])).toEqual({ latest: null, previous: null, movement: null, stale: true })
    expect(trackOf([])).toEqual({ latest: null, previous: null, movement: null, stale: false })
  })
})

describe('what is worth telling outside the table (R7)', () => {
  const NOW = new Date('2026-12-26T09:00:00Z')
  const setback = (now: number | null, before: number | null) => setbackOf(trackOf([measured('2026-12-22', now), measured('2026-12-15', before)]), NOW)

  it('a way out of the first three, or five places lost', () => {
    expect(setback(4, 3)).toEqual({ from: 3, to: 4 })
    expect(setback(13, 8)).toEqual({ from: 8, to: 13 })
    expect(setback(null, 2)).toEqual({ from: 2, to: null })
    expect(setback(null, 12)).toEqual({ from: 12, to: null })
  })

  it('not less, nor a place gained, nor a first measure', () => {
    for (const [now, before] of [[3, 1], [12, 8], [4, 9], [6, 6], [30, null], [null, null], [null, 48]]) expect(setback(now, before)).toBeNull()
    expect(setbackOf(trackOf([measured('2026-12-22', 9)]), NOW)).toBeNull()
    expect(setbackOf(trackOf([]), NOW)).toBeNull()
  })

  it('no longer once the measure is more than a week old', () => {
    const track = trackOf([missed('2026-12-29'), measured('2026-12-22', 9), measured('2026-12-15', 2)])
    expect(setbackOf(track, new Date('2026-12-29T09:00:00Z'))).toEqual({ from: 2, to: 9 })
    expect(setbackOf(track, new Date('2026-12-30T09:00:00Z'))).toBeNull()
  })
})
