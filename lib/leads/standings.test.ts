import { describe, expect, it, vi } from 'vitest'
import type { PlaceFinder } from '@/lib/gbp/browser'
import type { Place } from '@/src/core/domain/leads/standing'
import type { LeadToPlace } from './standing-store'
import { PLACED_PER_PASS } from '@/src/core/domain/leads/standing'
import { placeProspects, type StandingsDeps } from './standings'

const NOW = new Date('2026-12-29T12:20:00Z')
const lead = (n: number): LeadToPlace => ({ leadId: `lead-${n}`, domain: `site-${n}.fr`, siteUrl: `https://site-${n}.fr/`, name: `PLOMBERIE ${n}`, attempts: 0, trade: 'plombier', town: 'Brest' })
const place = (n: number, website = `https://concurrent-${n}.test/`): Place => ({ feature: String(10_000 + n), name: `Concurrent ${n}`, rating: 5, reviews: 12, website, phone: null })
const LIST = Array.from({ length: 30 }, (_, index) => place(index + 1))

function setUp(overrides: Partial<StandingsDeps> = {}, leads = [lead(1)]) {
  const search = vi.fn<PlaceFinder['search']>(async (query) => ({ outcome: 'ok', detail: null, places: query.startsWith('plombier') ? LIST : [] }))
  const saveStanding = vi.fn<StandingsDeps['saveStanding']>(async () => {})
  const deps: StandingsDeps = {
    settings: async () => ({ enabled: true, sireneKey: 'cle' }),
    finder: { search },
    session: { session: async () => ({ status: 'ok', detail: null, changed_at: '' }) },
    leadsToPlace: async () => leads,
    readSiteWords: async () => ({ text: 'Votre plombier à Brest', hosts: ['site.fr'], phones: [] }),
    saveStanding,
    now: () => NOW,
    pause: async () => {},
    ...overrides,
  }
  const saved = () => saveStanding.mock.calls.map(([{ leadId }, { outcome }]) => [leadId, outcome])
  return { deps, search, saveStanding, saved }
}

describe('rien ne s ouvre', () => {
  it('prospection coupee, Chrome absent, ou compte Google a reprendre', async () => {
    const cut = setUp({ settings: async () => ({ enabled: false, sireneKey: 'cle' }) })
    expect(await placeProspects(cut.deps)).toEqual({ status: 'off', reason: 'disabled' })
    expect(await placeProspects(setUp({ finder: null }).deps)).toEqual({ status: 'off', reason: 'no_browser' })
    const waiting = setUp({ session: { session: async () => ({ status: 'login_required', detail: null, changed_at: '' }) } })
    expect(await placeProspects(waiting.deps)).toMatchObject({ status: 'stopped' })
    for (const { search, saveStanding } of [cut, waiting]) {
      expect(search).not.toHaveBeenCalled()
      expect(saveStanding).not.toHaveBeenCalled()
    }
  })
})

describe('un prospect', () => {
  it('se cherche par son metier et sa ville, puis par son nom', async () => {
    const { deps, search, saveStanding } = setUp()
    expect(await placeProspects(deps)).toEqual({ status: 'done', read: 1, placed: 1 })
    expect(search.mock.calls).toEqual([['plombier Brest'], ['plomberie 1 Brest']])
    expect(saveStanding).toHaveBeenCalledWith(lead(1), expect.objectContaining({ outcome: 'absent', audience: 'local', trade: 'plombier', town: 'Brest', query: 'plombier Brest', resultsRead: 30, competitor: expect.objectContaining({ name: 'Concurrent 1' }) }), '2026-12-29')
  })

  it('deja dans la liste, son nom ne se cherche pas', async () => {
    const { deps, search, saved } = setUp({ finder: null })
    search.mockResolvedValue({ outcome: 'ok', detail: null, places: [place(1), place(2, 'https://www.site-1.fr/')] })
    await placeProspects({ ...deps, finder: { search } })
    expect(search).toHaveBeenCalledTimes(1)
    expect(saved()).toEqual([['lead-1', 'ranked']])
  })

  it('un site ferme, ou une liste illisible, se retente un autre jour', async () => {
    const closed = setUp({ readSiteWords: async () => null })
    expect(await placeProspects(closed.deps)).toEqual({ status: 'done', read: 1, placed: 0 })
    // Ce que son site avait dit reste : la prochaine recherche en a besoin.
    expect(closed.saveStanding.mock.calls[0][1]).toEqual({ outcome: 'unreadable', audience: 'local', trade: 'plombier', town: 'Brest' })
    expect(closed.search).not.toHaveBeenCalled()
    const { deps, search, saved } = setUp()
    search.mockResolvedValue({ outcome: 'unreadable', detail: 'x', places: [] })
    await placeProspects(deps)
    expect(saved()).toEqual([['lead-1', 'unreadable']])
  })
})

describe('Chrome est partage', () => {
  it(`${PLACED_PER_PASS} prospects cherches par passage, pas un de plus`, async () => {
    const { deps, saved } = setUp({}, Array.from({ length: 9 }, (_, index) => lead(index + 1)))
    expect(await placeProspects(deps)).toMatchObject({ status: 'done', placed: PLACED_PER_PASS })
    expect(saved()).toHaveLength(PLACED_PER_PASS)
  })

  it('Google demande si c est un robot : note, et tout s arrete', async () => {
    const { deps, search, saved } = setUp({}, [lead(1), lead(2)])
    search.mockResolvedValue({ outcome: 'challenge', detail: 'x', places: [] })
    expect(await placeProspects(deps)).toEqual({ status: 'stopped', read: 1, placed: 1 })
    expect(saved()).toEqual([['lead-1', 'challenge']])
  })

  it('Chrome pris par une autre tache : rien n est note, le passage suivant reprend', async () => {
    const { deps, search, saveStanding } = setUp({}, [lead(1), lead(2)])
    search.mockResolvedValue({ outcome: 'busy', detail: null, places: [] })
    expect(await placeProspects(deps)).toEqual({ status: 'busy', read: 1, placed: 0 })
    expect(saveStanding).not.toHaveBeenCalled()
  })

  it('un site ferme n entame pas les cinq recherches du passage', async () => {
    const { deps, saved } = setUp({}, Array.from({ length: 7 }, (_, index) => lead(index + 1)))
    const readSiteWords = vi.fn(deps.readSiteWords).mockResolvedValueOnce(null)
    expect(await placeProspects({ ...deps, readSiteWords })).toEqual({ status: 'done', read: PLACED_PER_PASS + 1, placed: PLACED_PER_PASS })
    expect(saved()[0]).toEqual(['lead-1', 'unreadable'])
  })

  it('une base qui refuse arrete le passage', async () => {
    const { deps } = setUp({ saveStanding: async () => { throw new Error('place non enregistrée') } })
    expect(await placeProspects(deps)).toEqual({ status: 'failed', read: 1, placed: 1, message: 'place non enregistrée' })
  })
})
