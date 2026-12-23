import { describe, expect, it } from 'vitest'
import { demandOf, representativeVolume, scoreSubject, type ScoreInput } from './score'

const ads = (low: number, high: number) => ({ low, high, source: 'google_ads' as const })
const seen = (count: number) => ({ low: count, high: count, source: 'search_console' as const })
const input = (overrides: Partial<ScoreInput> = {}): ScoreInput => ({
  demand: ads(100, 1000), intent: 'local', bidHigh: null, nationwide: false, sitePosition: null, ...overrides,
})
const score = (overrides: Partial<ScoreInput> = {}) => scoreSubject(input(overrides)).score

describe('demandOf', () => {
  it('keeps the best witness', () => {
    expect(demandOf({ volumeLow: 10, volumeHigh: 100 }, 150)).toEqual(seen(150))
    expect(demandOf({ volumeLow: 100, volumeHigh: 1000 }, 20)).toEqual(ads(100, 1000))
  })

  it('says unknown, never zero, when nobody measured it', () => {
    expect(demandOf(null, null)).toBeNull()
    expect(demandOf({ volumeLow: null, volumeHigh: null }, 0.4)).toBeNull()
  })
})

describe('representativeVolume', () => {
  it('takes the geometric middle of a range and leaves a figure alone', () => {
    expect(representativeVolume({ low: 100, high: 1000 })).toBe(316)
    expect(representativeVolume({ low: 0, high: 10 })).toBe(3)
    expect(representativeVolume({ low: 129, high: 129 })).toBe(129)
  })
})

describe('scoreSubject', () => {
  it('puts the roofer’s town before the trade in all of France', () => {
    expect(score()).toBeGreaterThan(score({ demand: ads(10_000, 100_000), nationwide: true }))
  })

  it('weighs the intent, the price of the click and the volume', () => {
    expect(score({ intent: 'informational' })).toBeLessThan(score({ intent: 'commercial' }))
    expect(score({ bidHigh: 9 })).toBeGreaterThan(score({ bidHigh: 1 }))
    expect(score({ bidHigh: 500 })).toBe(score({ bidHigh: 10 }))
    expect(score({ demand: ads(10, 100) })).toBeLessThan(score())
  })

  it('raises a subject the site is seen for at 21 to 50, not one it already ranks for or never showed', () => {
    expect(score({ sitePosition: 35 })).toBeGreaterThan(score())
    expect(score({ sitePosition: 12 })).toBe(score())
    expect(score({ sitePosition: 80 })).toBe(score())
  })

  it('never ranks a few appearances below a subject nobody measured', () => {
    expect(score({ demand: seen(4) })).toBe(score({ demand: null }))
    expect(score({ demand: seen(129) })).toBeGreaterThan(score({ demand: null }))
  })

  it('says in words what weighed on it', () => {
    expect(scoreSubject(input({ demand: null })).parts.reasons.join()).toMatch(/Volume inconnu/)
    expect(scoreSubject(input({ demand: ads(10_000, 100_000), nationwide: true, sitePosition: 35.4 })).parts.reasons).toHaveLength(3)
    expect(scoreSubject(input()).parts.reasons).toEqual([])
  })
})
