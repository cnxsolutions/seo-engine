import { describe, expect, it } from 'vitest'
import {
  AUTO_MIN_SENT,
  canGoAutomatic,
  DEFAULT_TRACKING_PERIOD,
  isActivityGroup,
  isRegion,
  purgeBefore,
  rate,
  readPeriod,
  segmentTrouble,
  windowStart,
} from './tracking'

describe('rate', () => {
  it('divides, and says nothing over nothing', () => {
    expect(rate(1, 4)).toBe(0.25)
    expect(rate(0, 0)).toBeNull()
  })
})

describe('segmentTrouble', () => {
  it('stops a segment at its first complaint, whatever its size', () => {
    expect(segmentTrouble({ sent: 1000, complaints: 1, bounced: 0 })).toBe('complaints')
  })

  it('stops a segment whose bounces pass 3 %', () => {
    expect(segmentTrouble({ sent: 100, complaints: 0, bounced: 4 })).toBe('bounces')
    expect(segmentTrouble({ sent: 100, complaints: 0, bounced: 3 })).toBeNull()
  })

  it('reads a complaint before the bounces', () => {
    expect(segmentTrouble({ sent: 10, complaints: 1, bounced: 5 })).toBe('complaints')
  })

  it('finds nothing wrong with nothing sent', () => {
    expect(segmentTrouble({ sent: 0, complaints: 0, bounced: 0 })).toBeNull()
  })
})

describe('canGoAutomatic', () => {
  it('asks for enough e-mails sent before trusting the rates', () => {
    expect(canGoAutomatic({ sent: AUTO_MIN_SENT - 1, complaints: 0, bounced: 0 })).toBe(false)
    expect(canGoAutomatic({ sent: AUTO_MIN_SENT, complaints: 0, bounced: 0 })).toBe(true)
  })

  it('refuses a segment with a complaint or too many bounces', () => {
    expect(canGoAutomatic({ sent: 50, complaints: 1, bounced: 0 })).toBe(false)
    expect(canGoAutomatic({ sent: 50, complaints: 0, bounced: 2 })).toBe(false)
  })
})

describe('purgeBefore', () => {
  it('goes back three years, to the same instant', () => {
    expect(purgeBefore(new Date('2029-12-20T01:30:00Z'))).toBe('2026-12-20T01:30:00.000Z')
  })

  it('rolls a 29 February over to 1 March', () => {
    expect(purgeBefore(new Date('2028-02-29T00:00:00Z'))).toBe('2025-03-01T00:00:00.000Z')
  })
})

describe('windowStart', () => {
  it('counts whole days back', () => {
    expect(windowStart(new Date('2026-12-20T12:00:00Z'), 90)).toBe('2026-09-21T12:00:00.000Z')
  })
})

describe('readPeriod', () => {
  it('keeps a known period, and falls back on the default', () => {
    expect(readPeriod('30')).toBe(30)
    expect(readPeriod('365')).toBe(365)
    expect(readPeriod('7')).toBe(DEFAULT_TRACKING_PERIOD)
    expect(readPeriod(undefined)).toBe(DEFAULT_TRACKING_PERIOD)
  })
})

describe('guards', () => {
  it('knows the keys migration 039 returns, and nothing else', () => {
    expect(isActivityGroup('btp')).toBe(true)
    expect(isActivityGroup('BTP')).toBe(false)
    expect(isRegion('2A')).toBe(false)
    expect(isRegion('94')).toBe(true)
    expect(isRegion('autre')).toBe(true)
  })
})
