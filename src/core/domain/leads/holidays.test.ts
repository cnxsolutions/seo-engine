import { describe, expect, it } from 'vitest'
import { easterSunday, frenchPublicHolidays, isFrenchPublicHoliday } from './holidays'

describe('easterSunday', () => {
  it('finds Easter, early and late, across centuries', () => {
    expect(easterSunday(2008)).toBe('2008-03-23')
    expect(easterSunday(2011)).toBe('2011-04-24')
    expect(easterSunday(2024)).toBe('2024-03-31')
    expect(easterSunday(2025)).toBe('2025-04-20')
    expect(easterSunday(2026)).toBe('2026-04-05')
    expect(easterSunday(2027)).toBe('2027-03-28')
    expect(easterSunday(2038)).toBe('2038-04-25')
  })
})

describe('frenchPublicHolidays', () => {
  it('lists the eleven holidays of the Code du travail, in date order', () => {
    expect(frenchPublicHolidays(2027)).toEqual([
      '2027-01-01',
      '2027-03-29', // lundi de Pâques
      '2027-05-01',
      '2027-05-06', // Ascension
      '2027-05-08',
      '2027-05-17', // lundi de Pentecôte
      '2027-07-14',
      '2027-08-15',
      '2027-11-01',
      '2027-11-11',
      '2027-12-25',
    ])
  })

  it('moves Easter Monday, Ascension and Whit Monday with Easter', () => {
    const holidays = frenchPublicHolidays(2026)
    expect(holidays).toContain('2026-04-06')
    expect(holidays).toContain('2026-05-14')
    expect(holidays).toContain('2026-05-25')
  })
})

describe('isFrenchPublicHoliday', () => {
  it('knows Christmas and New Year, not the days around them', () => {
    expect(isFrenchPublicHoliday('2026-12-24')).toBe(false)
    expect(isFrenchPublicHoliday('2026-12-25')).toBe(true)
    // Saint-Étienne: a holiday in Alsace-Moselle only.
    expect(isFrenchPublicHoliday('2026-12-26')).toBe(false)
    expect(isFrenchPublicHoliday('2027-01-01')).toBe(true)
    expect(isFrenchPublicHoliday('2027-01-04')).toBe(false)
  })
})
