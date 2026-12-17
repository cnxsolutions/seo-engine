import { describe, expect, it } from 'vitest'
import { CATCH_UP_DAYS, creationWindow, daysToCollect, parisDay, shiftDay } from './collection-days'

describe('parisDay', () => {
  it('compte le jour a Paris, pas en UTC', () => {
    // 23 h 30 UTC le 16/12 : deja le 17 a Paris (UTC+1 en hiver).
    expect(parisDay(new Date('2026-12-16T23:30:00Z'))).toBe('2026-12-17')
    // 22 h 30 UTC le 30/06 : deja le 1er juillet a Paris (UTC+2 en ete).
    expect(parisDay(new Date('2026-06-30T22:30:00Z'))).toBe('2026-07-01')
  })
})

describe('shiftDay', () => {
  it('traverse les mois, les annees et le 29 fevrier', () => {
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftDay('2028-03-01', -1)).toBe('2028-02-29')
    expect(shiftDay('2026-03-29', 1)).toBe('2026-03-30')
  })
})

describe('daysToCollect', () => {
  it('rend la semaine passee jusqu a hier, du plus ancien au plus recent', () => {
    const days = daysToCollect('2026-12-17', new Set())
    expect(days).toHaveLength(CATCH_UP_DAYS)
    expect(days[0]).toBe('2026-12-10')
    expect(days.at(-1)).toBe('2026-12-16')
  })

  it('saute les jours deja collectes et ne rattrape pas au-dela d une semaine', () => {
    const done = new Set(['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15'])
    expect(daysToCollect('2026-12-17', done)).toEqual(['2026-12-16'])
    expect(daysToCollect('2026-12-17', new Set([...done, '2026-12-16']))).toEqual([])
  })
})

describe('creationWindow', () => {
  it('garde les creations des trente derniers jours, et un debut d activite declare un peu plus tard', () => {
    expect(creationWindow('2026-12-16')).toEqual({ from: '2026-11-16', to: '2027-01-15' })
  })
})
