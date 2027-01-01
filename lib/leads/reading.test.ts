import { describe, expect, it, vi } from 'vitest'
import type { ReadBusiness } from '@/src/core/domain/leads/standing'
import { READ_PER_RUN, sortProspects, type ReadingDeps } from './reading'
import type { QueuedLead } from './standing-store'

const lead = (n: number): QueuedLead => ({ leadId: `lead-${n}`, domain: `site-${n}.test`, siteUrl: `https://site-${n}.test/`, name: `ENTREPRISE ${n}`, attempts: 0 })
const SITE = 'Votre plombier à Brest. La laque satinée pour vos meubles, livrée chez vous.'
const answer = (overrides: Partial<ReadBusiness>): ReadBusiness => ({ audience: 'local', trade: 'plombier', quote: 'Votre plombier', town: 'Brest', products: [], selling: null, ...overrides })

function setUp(overrides: Partial<ReadingDeps> = {}, leads = [lead(1)]) {
  const saveStanding = vi.fn<ReadingDeps['saveStanding']>(async () => {})
  const leadsToRead = vi.fn<ReadingDeps['leadsToRead']>(async () => leads)
  const deps: ReadingDeps = {
    settings: async () => ({ enabled: true, sireneKey: 'cle' }),
    leadsToRead,
    readSiteWords: async () => ({ text: SITE, hosts: [], phones: [] }),
    readBusiness: async () => answer({}),
    saveStanding,
    now: () => new Date('2026-12-31T05:00:00Z'),
    ...overrides,
  }
  return { deps, leadsToRead, saveStanding, saved: () => saveStanding.mock.calls.map(([, standing]) => standing) }
}

describe('le tri des prospects (P9f)', () => {
  it('coupe avec la prospection : aucun site ouvert', async () => {
    const { deps, leadsToRead } = setUp({ settings: async () => ({ enabled: false, sireneKey: 'cle' }) })
    expect(await sortProspects(deps)).toEqual({ status: 'off' })
    expect(leadsToRead).not.toHaveBeenCalled()
  })

  it('tous ceux qui attendent en un passage, sans Chrome ni Google Maps', async () => {
    const { deps, leadsToRead, saveStanding } = setUp({}, Array.from({ length: 190 }, (_, index) => lead(index + 1)))
    expect(await sortProspects(deps)).toEqual({ status: 'done', read: 190, local: 190, shops: 0 })
    expect(leadsToRead).toHaveBeenCalledWith('2026-12-31', READ_PER_RUN)
    expect(new Set(saveStanding.mock.calls.map(([{ leadId }]) => leadId)).size).toBe(190)
  })

  it.each([
    ['un metier et une ville : a chercher sur Google Maps', answer({}), { audience: 'local', outcome: 'waiting', trade: 'plombier', town: 'Brest' }],
    ['un metier que le site ne dit pas', answer({ trade: 'boulanger', quote: 'pain frais' }), { audience: 'local', outcome: 'no_trade', town: 'Brest' }],
    ['une ville que le site ne nomme pas', answer({ town: 'Quimper' }), { audience: 'local', outcome: 'no_town', trade: 'plombier', town: null }],
    ['une boutique : a chercher sur Google', answer({ audience: 'shop', trade: null, products: ['laque satinée', 'robe de mariée'], selling: 'open' }), { audience: 'shop', outcome: 'waiting', products: ['laque satinée'] }],
    ['une boutique en precommande', answer({ audience: 'shop', products: ['laque satinée'], selling: 'preorder' }), { audience: 'shop', outcome: 'preorder', products: ['laque satinée'] }],
    ['un logiciel', answer({ audience: 'online', trade: null, quote: null, town: null }), { audience: 'online', outcome: 'online', trade: null, town: null }],
    ['une agence', answer({ audience: 'agency', trade: null, quote: null, town: null }), { audience: 'agency', outcome: 'agency', trade: null, town: null }],
  ])('%s', async (_what, read, expected) => {
    const { deps, saved } = setUp({ readBusiness: async () => read })
    await sortProspects(deps)
    expect(saved()).toEqual([expected])
  })

  it('un site ferme, ou une reponse illisible du modele : un autre jour', async () => {
    const closed = setUp({ readSiteWords: async () => null })
    expect(await sortProspects(closed.deps)).toMatchObject({ status: 'done', read: 1, local: 0 })
    expect(closed.saved()).toEqual([{ outcome: 'unreadable' }])
    const mute = setUp({ readBusiness: async () => null })
    await sortProspects(mute.deps)
    expect(mute.saved()).toEqual([{ outcome: 'unreadable' }])
  })

  it('un modele injoignable arrete tout sans rien noter : personne n est « illisible »', async () => {
    const readBusiness = vi.fn(async () => { throw new Error('OpenAI ne répond pas') })
    const { deps, saveStanding } = setUp({ readBusiness }, Array.from({ length: 50 }, (_, index) => lead(index + 1)))
    expect(await sortProspects(deps)).toEqual({ status: 'failed', message: 'OpenAI ne répond pas', read: 0, local: 0, shops: 0 })
    expect(saveStanding).not.toHaveBeenCalled()
    expect(readBusiness.mock.calls.length).toBeLessThan(10)
  })
})
