import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/geo/departments', async (original) => ({
  ...(await original<typeof import('@/lib/geo/departments')>()),
  resolveCommuneDepartments: vi.fn(async () => new Map()),
  campaignDepartments: vi.fn(() => ['Marne']),
}))

const { MIN_TOWN_POPULATION, namedPlaces, zoneTowns } = await import('./zone-towns')

const local = { communes: ['Châlons-en-Champagne'], department: 'Marne' }

const answers: Record<string, unknown> = {
  '/departements?fields=nom,code': [{ nom: 'Marne', code: '51' }, { nom: 'Haute-Marne', code: '52' }, { nom: 'Aube', code: '10' }],
  '/departements/51/communes?fields=nom,population': [
    { nom: 'Épernay', population: 22_000 }, { nom: 'Châlons-en-Champagne', population: 44_000 }, { nom: 'Recy', population: MIN_TOWN_POPULATION - 1 }, { nom: 'Sans compte' },
  ],
  '/departements/10/communes?fields=nom,population': [{ nom: 'Troyes', population: 60_000 }],
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(answers[url.replace('https://geo.api.gouv.fr', '')] ?? [])))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('zoneTowns', () => {
  it('adds the towns of every department named, the typed ones first', async () => {
    expect(await zoneTowns(local, ['Aube'])).toEqual({
      names: ['Châlons-en-Champagne', 'Aube', 'Marne', 'Épernay', 'Troyes'],
      // A page is written for a commune, never for a department.
      cities: ['Châlons-en-Champagne', 'Épernay', 'Troyes'],
      complete: true,
    })
  })

  it('does not take a commune for the department of the same name', async () => {
    const { names } = await zoneTowns({ communes: ['Châlons-en-Champagne', 'Aube'], department: 'Marne' }, ['Aube'])
    expect(names).toContain('Épernay')
    expect(names).not.toContain('Troyes')
  })

  it('keeps the places typed when the referential does not answer, and says so', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('réseau') }))
    expect(await zoneTowns(local, [])).toEqual({ names: ['Châlons-en-Champagne', 'Marne'], cities: ['Châlons-en-Champagne'], complete: false })
  })

  it('says so too when one department is missing', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.includes('/10/') ? new Response('', { status: 503 }) : Response.json(answers[url.replace('https://geo.api.gouv.fr', '')])))
    const { names, complete } = await zoneTowns(local, ['Aube'])
    expect(names).toContain('Épernay')
    expect(complete).toBe(false)
  })

  it('has no town for a national campaign, and asks nobody', async () => {
    expect(await zoneTowns({ communes: ['France'] }, ['Aube'])).toEqual({ names: [], cities: [], complete: true })
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('namedPlaces', () => {
  it('names each place once, « France » left out', () => {
    expect(namedPlaces(local, ['marne', 'France', ' Aube '])).toEqual(['Châlons-en-Champagne', 'marne', 'Aube'])
  })
})
