import { describe, expect, it, vi } from 'vitest'

const settings = vi.hoisted(() => ({ current: { enabled: true, sireneKey: 'cle' as string | null } }))
const collections = vi.hoisted(() => ({ current: [] as Array<{ source: 'sirene' | 'afnic'; day: string }> }))

vi.mock('@/lib/settings/values', () => ({ prospectionSettings: async () => settings.current }))
vi.mock('./companies', () => ({ countCompanies: async () => 12 }))
vi.mock('./domains', () => ({ domainFigures: async () => ({ checkedCompanies: 10, found: 4, withSite: 3 }) }))
vi.mock('./prospects', () => ({ prospectFigures: async () => ({ sitesRead: 9, prospects: 5, proven: 2, withEmail: 1, audits: 1, opposed: 0 }) }))
vi.mock('./messages', () => ({ messageCounts: async () => ({ ready: 2, validated: 1, sent: 0 }) }))
vi.mock('./collections', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./collections')>()),
  latestCollections: async () => collections.current,
}))

const { excludedDetail, excludedTotal, loadLeadsOverview } = await import('./overview')

describe('excludedDetail', () => {
  it('dit chaque motif avec son nombre, dans l ordre des regles', () => {
    expect(excludedDetail({ societe_civile: 38, personne_physique: 412, diffusion_partielle: 5 })).toBe(
      '5 refusent la prospection · 412 entrepreneurs individuels · 38 SCI et sociétés civiles',
    )
    expect(excludedTotal({ societe_civile: 38, personne_physique: 412, diffusion_partielle: 5 })).toBe(455)
  })

  it('dit aussi les noms illisibles d une liste AFNIC, apres les motifs des entreprises', () => {
    expect(excludedDetail({ nom_illisible: 2, personne_physique: 1 })).toBe('1 entrepreneurs individuels · 2 noms illisibles')
  })

  it('ne dit rien quand rien n a ete ecarte', () => {
    expect(excludedDetail({})).toBeNull()
    expect(excludedTotal({})).toBe(0)
  })
})

describe('loadLeadsOverview', () => {
  it('dit si la collecte tourne, est coupee, ou attend sa cle', async () => {
    expect(await loadLeadsOverview()).toEqual({
      state: 'on',
      keptTotal: 12,
      lastCompaniesDay: null,
      domains: { checkedCompanies: 10, found: 4, withSite: 3 },
      prospects: { sitesRead: 9, prospects: 5, proven: 2, withEmail: 1, audits: 1, opposed: 0 },
      collections: [],
      messages: { ready: 2, validated: 1, sent: 0 },
    })

    settings.current = { enabled: false, sireneKey: 'cle' }
    expect((await loadLeadsOverview()).state).toBe('off')

    settings.current = { enabled: true, sireneKey: null }
    expect((await loadLeadsOverview()).state).toBe('no_key')
  })

  it('la derniere journee lue est celle des entreprises, meme si l AFNIC a ete lue apres', async () => {
    collections.current = [
      { source: 'afnic', day: '2026-12-17' },
      { source: 'sirene', day: '2026-12-16' },
    ]
    expect((await loadLeadsOverview()).lastCompaniesDay).toBe('2026-12-16')
  })
})
