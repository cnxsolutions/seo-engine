import { describe, expect, it, vi } from 'vitest'

const settings = vi.hoisted(() => ({ current: { enabled: true, sireneKey: 'cle' as string | null } }))

vi.mock('@/lib/settings/values', () => ({ prospectionSettings: async () => settings.current }))
vi.mock('./companies', () => ({ countCompanies: async () => 12 }))
vi.mock('./collections', () => ({ latestCollections: async () => [] }))

const { excludedDetail, excludedTotal, loadLeadsOverview } = await import('./overview')

describe('excludedDetail', () => {
  it('dit chaque motif avec son nombre, dans l ordre des regles', () => {
    expect(excludedDetail({ societe_civile: 38, personne_physique: 412, diffusion_partielle: 5 })).toBe(
      '5 refusent la prospection · 412 entrepreneurs individuels · 38 SCI et sociétés civiles',
    )
    expect(excludedTotal({ societe_civile: 38, personne_physique: 412, diffusion_partielle: 5 })).toBe(455)
  })

  it('ne dit rien quand rien n a ete ecarte', () => {
    expect(excludedDetail({})).toBeNull()
    expect(excludedTotal({})).toBe(0)
  })
})

describe('loadLeadsOverview', () => {
  it('dit si la collecte tourne, est coupee, ou attend sa cle', async () => {
    expect(await loadLeadsOverview()).toEqual({ state: 'on', keptTotal: 12, collections: [] })

    settings.current = { enabled: false, sireneKey: 'cle' }
    expect((await loadLeadsOverview()).state).toBe('off')

    settings.current = { enabled: true, sireneKey: null }
    expect((await loadLeadsOverview()).state).toBe('no_key')
  })
})
