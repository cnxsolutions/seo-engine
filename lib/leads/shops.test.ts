import { describe, expect, it, vi } from 'vitest'
import { SerpUnavailableError } from '@/lib/serp/fetch'
import type { FirstPage } from '@/lib/serp/first-page'
import type { HolderKind } from '@/src/core/domain/leads/shop'
import { searchShops, type ShopsDeps } from './shops'
import type { ShopToSearch } from './standing-store'

const shop = (n: number, overrides: Partial<ShopToSearch> = {}): ShopToSearch => ({
  leadId: `lead-${n}`, domain: `boutique-${n}.test`, siteUrl: `https://www.boutique-${n}.test/`, name: `BOUTIQUE ${n}`, attempts: 0, products: ['laque satinée'], ...overrides,
})
const page = (hosts: readonly string[], ai: FirstPage['ai'] = null): FirstPage => ({
  results: hosts.map((host, index) => ({ position: index + 1, url: `https://${host}/laque`, host, title: host })), ai,
})
const KINDS: Record<string, HolderKind> = { 'couleurs.test': 'specialist', 'bazar.test': 'generalist', 'usine.test': 'maker', 'bijoux.test': 'specialist' }
const HOMES: Record<string, string> = { 'couleurs.test': 'Laques et peintures', 'bazar.test': 'Laques, jouets, outils', 'usine.test': 'Nos laques', 'bijoux.test': 'Bagues et colliers' }

function setUp(pages: Record<string, FirstPage | Error>, overrides: Partial<ShopsDeps> = {}, shops = [shop(1)]) {
  const saveStanding = vi.fn<ShopsDeps['saveStanding']>(async () => {})
  const firstPage = vi.fn<ShopsDeps['firstPage']>(async (query) => {
    const found = pages[query] ?? (query.startsWith('site:') ? page(['boutique-1.test']) : page(['www.amazon.fr']))
    if (found instanceof Error) throw found
    return found
  })
  const judgeHolders = vi.fn<ShopsDeps['judgeHolders']>(async (_product, homes) => new Map(homes.map(({ host }) => [host, KINDS[host] ?? 'other'])))
  const deps: ShopsDeps = {
    settings: async () => ({ enabled: true, sireneKey: 'cle' }),
    searches: async () => ({ left: 250, renewsOn: '2027-01-30' }),
    shopsToSearch: async () => shops,
    suggestions: async (product) => [`${product} blanche`],
    firstPage,
    readHome: async (url) => HOMES[new URL(url).hostname] ?? null,
    readSiteWords: async () => ({ text: 'La laque satinée blanche pour vos meubles', hosts: [], phones: [] }),
    judgeHolders,
    saveStanding,
    now: () => new Date('2026-12-31T05:10:00Z'),
    ...overrides,
  }
  return { deps, firstPage, judgeHolders, saveStanding, asked: () => firstPage.mock.calls.map(([query]) => query), saved: () => saveStanding.mock.calls.map(([, standing]) => standing) }
}

describe('une boutique sur Google (P9f)', () => {
  it('pas sur la premiere page : qui la tient, le concurrent, et si Google connait son site', async () => {
    const { deps, asked, saved } = setUp({ 'laque satinée': page(['www.amazon.fr', 'bazar.test', 'ferme.test', 'couleurs.test'], { hosts: ['couleurs.test'] }) })
    expect(await searchShops(deps)).toEqual({ status: 'done', searched: 1, rivals: 1 })
    expect(asked()).toEqual(['laque satinée', 'site:boutique-1.test'])
    const rival = { rank: 4, host: 'couleurs.test', url: 'https://couleurs.test/laque', kind: 'specialist' }
    expect(saved()).toEqual([{
      audience: 'shop', products: ['laque satinée'], outcome: 'unlisted', query: 'laque satinée', rank: null, resultsRead: 4,
      google: {
        known: true, ai: 'cites', rival,
        holders: [
          { rank: 1, host: 'amazon.fr', url: 'https://www.amazon.fr/laque', kind: 'big' },
          { rank: 2, host: 'bazar.test', url: 'https://bazar.test/laque', kind: 'generalist' },
          { rank: 3, host: 'ferme.test', url: 'https://ferme.test/laque', kind: null },
          rival,
        ],
      },
    }])
  })

  it('sur la premiere page : son rang, et aucune recherche pour savoir si Google la connait', async () => {
    const { deps, asked, saved } = setUp({ 'laque satinée': page(['couleurs.test', 'www.boutique-1.test']) })
    await searchShops(deps)
    expect(asked()).toEqual(['laque satinée'])
    expect(saved()[0]).toMatchObject({ outcome: 'listed', rank: 2, google: { known: true, ai: 'none', rival: { host: 'couleurs.test' } } })
  })

  it('Google ne montre aucune page de son site ; une panne ne le dit pas (B6)', async () => {
    const found = page(['couleurs.test'])
    const none = setUp({ 'laque satinée': found, 'site:boutique-1.test': page([]) })
    await searchShops(none.deps)
    expect(none.saved()[0].google?.known).toBe(false)
    const down = setUp({ 'laque satinée': found, 'site:boutique-1.test': new SerpUnavailableError('coupure', 'network') })
    await searchShops(down.deps)
    expect(down.saved()[0]).toMatchObject({ outcome: 'unlisted', google: { known: null } })
  })

  it('les grandes enseignes ne sont pas soumises au modele, et une boutique qui n en parle pas n est pas comparable', async () => {
    const { deps, judgeHolders, saved } = setUp({ 'laque satinée': page(['www.amazon.fr', 'bijoux.test', 'couleurs.test']) })
    await searchShops(deps)
    expect(judgeHolders.mock.calls[0][1].map(({ host }) => host)).toEqual(['bijoux.test', 'couleurs.test'])
    expect(saved()[0].google?.rival?.host).toBe('couleurs.test')
  })
})

describe('sans boutique comparable (B4)', () => {
  it('une seule recherche de plus : le produit suivant que les gens cherchent', async () => {
    const products = ['laque satinée', 'vernis mat', 'laque brillante', 'laque murale']
    const { deps, asked, saved } = setUp(
      { 'laque satinée': page(['usine.test']), 'laque brillante': page(['couleurs.test']) },
      { suggestions: async (product) => (product === 'vernis mat' ? [] : [`${product} blanche`]) },
      [shop(1, { products })],
    )
    await searchShops(deps)
    expect(asked()).toEqual(['laque satinée', 'laque brillante', 'site:boutique-1.test'])
    expect(saved()[0]).toMatchObject({ query: 'laque brillante', google: { rival: { host: 'couleurs.test' } } })
  })

  it('un seul produit : la recherche plus precise que Google propose et que le site porte', async () => {
    const { deps, asked, saved } = setUp({ 'laque satinée': page(['usine.test']), 'laque satinée blanche': page(['www.amazon.fr']) })
    expect(await searchShops(deps)).toEqual({ status: 'done', searched: 1, rivals: 0 })
    expect(asked()).toEqual(['laque satinée', 'laque satinée blanche', 'site:boutique-1.test'])
    // Rien de mieux : la premiere recherche reste, avec ceux qui tiennent la page.
    expect(saved()[0]).toMatchObject({ query: 'laque satinée', google: { rival: null, holders: [{ host: 'usine.test', kind: 'maker' }] } })
  })

  it('un produit trop long se cherche sous sa forme courte ; deux produits, une meme recherche, une fois', async () => {
    const { deps, asked } = setUp(
      { 'laque satinée': page(['usine.test']) },
      { suggestions: async (product) => (product === 'laque satinée' ? ['laque satinée bois'] : []) },
      [shop(1, { products: ['laque satinée invisible', 'laque satinée marine'] })],
    )
    await searchShops(deps)
    expect(asked()).toEqual(['laque satinée', 'site:boutique-1.test'])
  })

  it('un produit que personne ne cherche ne se cherche pas', async () => {
    const { deps, asked, saved } = setUp({}, { suggestions: async () => [] })
    await searchShops(deps)
    expect(asked()).toEqual([])
    expect(saved()).toEqual([{ audience: 'shop', products: ['laque satinée'], outcome: 'no_demand' }])
  })
})

describe('les recherches des clients passent d abord (B7)', () => {
  const shops = Array.from({ length: 6 }, (_, index) => shop(index + 1))

  it('s arrete a la reserve', async () => {
    const { deps, asked } = setUp({}, { searches: async () => ({ left: 107, renewsOn: '2027-01-30' }) }, shops)
    // Sept recherches libres, trois par boutique : deux boutiques.
    expect(await searchShops(deps)).toEqual({ status: 'reserve', searched: 2, rivals: 0 })
    expect(asked()).toHaveLength(6)
  })

  it('sous la reserve, aucune recherche', async () => {
    const { deps, asked, saveStanding } = setUp({}, { searches: async () => ({ left: 102, renewsOn: null }) }, shops)
    expect(await searchShops(deps)).toEqual({ status: 'reserve', searched: 0, rivals: 0 })
    expect(asked()).toEqual([])
    expect(saveStanding).not.toHaveBeenCalled()
  })

  it('un compte illisible, une cle absente ou la prospection coupee : rien ne se cherche', async () => {
    const mute = setUp({}, { searches: async () => { throw new Error('SerpApi injoignable') } })
    expect(await searchShops(mute.deps)).toEqual({ status: 'failed', message: 'SerpApi injoignable', searched: 0, rivals: 0 })
    const keyless = setUp({}, { searches: async () => null })
    expect(await searchShops(keyless.deps)).toEqual({ status: 'off', reason: 'no_key' })
    const cut = setUp({}, { settings: async () => ({ enabled: false, sireneKey: 'cle' }) })
    expect(await searchShops(cut.deps)).toEqual({ status: 'off', reason: 'disabled' })
    for (const { asked } of [mute, keyless, cut]) expect(asked()).toEqual([])
  })

  it('sans boutique a chercher, le compte ne se lit meme pas', async () => {
    const searches = vi.fn(async () => ({ left: 250, renewsOn: null }))
    expect(await searchShops(setUp({}, { searches }, []).deps)).toEqual({ status: 'done', searched: 0, rivals: 0 })
    expect(searches).not.toHaveBeenCalled()
  })

  it('un quota epuise arrete le passage ; une coupure se retente un autre jour', async () => {
    const spent = setUp({ 'laque satinée': new SerpUnavailableError('Quota SerpApi epuise (429).', 'quota') }, {}, shops)
    expect(await searchShops(spent.deps)).toMatchObject({ status: 'failed', searched: 0 })
    expect(spent.asked()).toHaveLength(1)
    expect(spent.saveStanding).not.toHaveBeenCalled()
    const cut = setUp({ 'laque satinée': new SerpUnavailableError('coupure', 'network') })
    await searchShops(cut.deps)
    expect(cut.saved()).toEqual([{ audience: 'shop', products: ['laque satinée'], outcome: 'unreadable', query: 'laque satinée' }])
  })
})
