import { describe, expect, it, vi } from 'vitest'
import { oldHomeLink } from './old-links'

const sites = vi.fn(async () => ['s1'])
const link = (search: Record<string, string | string[]>) => oldHomeLink(search, sites)

describe('oldHomeLink (UX-R6)', () => {
  it('leaves the home page alone, without reading the sites', async () => {
    expect(await link({})).toBeNull()
    expect(sites).not.toHaveBeenCalled()
  })

  it('leads each old link to the screen that took its figures over', async () => {
    expect(await link({ tab: 'performance' })).toBe('/analytics')
    expect(await link({ tab: 'performance', site: 's1' })).toBe('/analytics?site=s1')
    expect(await link({ site: 's1', days: '28' })).toBe('/sites/s1/performances?vue=production&days=28')
    expect(await link({ days: ['7', '28'] })).toBe('/dashboard/production?days=7')
  })

  it('never dead-ends on an unknown site or period', async () => {
    expect(await link({ site: 'gone' })).toBeNull()
    expect(await link({ site: 'gone', days: 'x' })).toBe('/dashboard/production?days=90')
  })
})
