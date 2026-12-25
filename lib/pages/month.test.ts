import { describe, expect, it } from 'vitest'
import { monthLabel, monthWeeks, readMonth, shiftMonth } from './month'

describe('the month of the calendar', () => {
  it('is the one asked for, or the current one in Paris', () => {
    expect(readMonth('2026-02', new Date('2026-12-25T09:00:00Z'))).toBe('2026-02')
    expect(readMonth('2026-13', new Date('2026-12-31T23:30:00Z'))).toBe('2027-01')
    expect(readMonth(undefined, new Date('2026-12-25T09:00:00Z'))).toBe('2026-12')
  })

  it('moves across the year', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(monthLabel('2026-12')).toBe('décembre 2026')
  })

  it('is made of whole weeks, from Monday', () => {
    const december = monthWeeks('2026-12')
    expect(december).toHaveLength(5)
    expect(december[0]).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    expect(december.at(-1)?.at(-1)).toBe('2027-01-03')
    // February 2027 starts on a Monday and holds four weeks to the day.
    expect(monthWeeks('2027-02')).toHaveLength(4)
  })
})
