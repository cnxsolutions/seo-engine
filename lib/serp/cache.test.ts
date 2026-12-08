// Le cache SERP depuis la migration 030 : une ligne par requête, langue ET
// moteur, et la cause d'une lecture manquée gardée pour la fiche (§ 3.10).

import { beforeEach, describe, expect, it, vi } from 'vitest'

const filters = vi.hoisted(() => [] as Array<[string, string]>)
const upserts = vi.hoisted(() => [] as Array<{ row: Record<string, unknown>; options: unknown }>)
const cached = vi.hoisted(() => ({ row: null as null | { payload: unknown; fetched_at: string } }))
const fetchSerp = vi.hoisted(() => vi.fn())

vi.mock('@/lib/supabase', () => ({
  createServiceClient: () => ({
    from: () => {
      const query = {
        select: () => query,
        eq: (column: string, value: string) => {
          filters.push([column, value])
          return query
        },
        maybeSingle: async () => ({ data: cached.row, error: null }),
        upsert: async (row: Record<string, unknown>, options: unknown) => {
          upserts.push({ row, options })
          return { error: null }
        },
      }
      return query
    },
  }),
}))
vi.mock('./fetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./fetch')>()),
  fetchSerp,
}))

const { readSerpSnapshot } = await import('./cache')
const { SerpUnavailableError } = await import('./fetch')

const parsed = {
  organic: [{ position: 1, url: 'https://un.example/', host: 'un.example', title: 'Un' }],
  peopleAlsoAsk: ['Une question ?'],
  relatedSearches: [],
  blocked: null,
}

beforeEach(() => {
  filters.length = 0
  upserts.length = 0
  cached.row = null
  fetchSerp.mockReset()
})

describe('readSerpSnapshot', () => {
  it('lit et écrit sous la clé (requête, langue, moteur)', async () => {
    fetchSerp.mockResolvedValue(parsed)

    const reading = await readSerpSnapshot('Plombier  Troyes', { engine: 'bing' })

    expect(filters).toEqual([['query', 'plombier troyes'], ['locale', 'fr-FR'], ['engine', 'bing']])
    expect(fetchSerp).toHaveBeenCalledWith('plombier troyes', expect.objectContaining({ engine: 'bing' }))
    expect(upserts).toEqual([
      {
        row: expect.objectContaining({ query: 'plombier troyes', locale: 'fr-FR', engine: 'bing', payload: parsed }),
        options: { onConflict: 'query,locale,engine' },
      },
    ])
    expect(reading).toMatchObject({ failure: null, snapshot: { engine: 'bing', fromCache: false, peopleAlsoAsk: ['Une question ?'] } })
  })

  it('Google reste le moteur par défaut', async () => {
    fetchSerp.mockResolvedValue(parsed)
    await readSerpSnapshot('plombier troyes')
    expect(filters).toContainEqual(['engine', 'google'])
  })

  it('une lecture fraîche en cache ne coûte aucune recherche', async () => {
    cached.row = { payload: parsed, fetched_at: new Date().toISOString() }

    const reading = await readSerpSnapshot('plombier troyes', { engine: 'google' })

    expect(fetchSerp).not.toHaveBeenCalled()
    expect(reading.snapshot).toMatchObject({ engine: 'google', fromCache: true })
  })

  it('sans lecture ni cache : la cause, en mots que l’écran peut montrer', async () => {
    fetchSerp.mockRejectedValue(new SerpUnavailableError('Quota SerpApi epuise (429).', 'quota'))

    const reading = await readSerpSnapshot('plombier troyes', { engine: 'bing' })

    expect(reading).toEqual({ snapshot: null, failure: 'Quota SerpApi épuisé.' })
  })

  it('une lecture ancienne vaut mieux que rien, et n’est pas comptée en échec', async () => {
    cached.row = { payload: parsed, fetched_at: '2026-11-01T00:00:00.000Z' }
    fetchSerp.mockRejectedValue(new SerpUnavailableError('SERP fetch failed: timeout', 'network'))

    const reading = await readSerpSnapshot('plombier troyes', { engine: 'google' })

    expect(reading.failure).toBeNull()
    expect(reading.snapshot).toMatchObject({ fromCache: true, fetchedAt: '2026-11-01T00:00:00.000Z' })
  })
})
