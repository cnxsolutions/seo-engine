import { describe, expect, it } from 'vitest'
import { accountOf } from './account'

describe('accountOf', () => {
  it('reads the account payload field by field', () => {
    expect(accountOf({ plan_name: 'Developer', total_searches_left: 4200, searches_per_month: 5000, this_month_usage: 800, plan_renewal_date: '2027-01-09' })).toEqual({
      plan: 'Developer', searchesLeft: 4200, searchesPerMonth: 5000, usedThisMonth: 800, renewsOn: '2027-01-09',
    })
    expect(accountOf({})).toEqual({ plan: null, searchesLeft: null, searchesPerMonth: null, usedThisMonth: null, renewsOn: null })
  })

  it('takes a renewal date in another shape for an unknown one', () => {
    expect(accountOf({ plan_renewal_date: 'January 9' }).renewsOn).toBeNull()
  })
})
