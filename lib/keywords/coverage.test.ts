import { describe, expect, it } from 'vitest'
import type { QueryPageStat } from '@/lib/google/performance'
import type { InventoryEntry, SiteInventory } from '@/src/core/domain/existing/inventory'
import { townsOf } from '@/src/core/domain/keywords/towns'
import { coverageReader } from './coverage'

const towns = townsOf(['Châlons-en-Champagne', 'Marne', 'Mairy-sur-Marne', 'Sens', 'Troyes'])
const stat = (query: string, path: string, position: number, impressions: number): QueryPageStat => ({ query, pageUrl: `https://x.fr${path}`, position, impressions, clicks: 0, ctr: 0 })
const page = (path: string, title: string, focusKeyword: string | null = null) =>
  ({ path, url: `https://x.fr${path}`, title, metaDescription: null, focusKeyword, canonicalPath: null, noindex: false, body: '', bodyIsExcerpt: true, origin: 'crawl', coversTopic: true, observedAt: '' }) as unknown as InventoryEntry
const inventory = (entries: InventoryEntry[]) => ({ siteId: 's', entries, takenPaths: new Set(), freshness: { state: 'fresh' }, crawledCount: 1, publishedCount: 0, truncated: false }) as unknown as SiteInventory
const cover = (main: string, variants: string[], stats: QueryPageStat[], entries: InventoryEntry[] = []) =>
  coverageReader({ inventory: inventory(entries), stats, towns, brand: 'BT' })({ main, variants })

describe('coverageReader', () => {
  it('is covered by the page Search Console shows in the first twenty', () => {
    const coverage = cover('couvreur chalons', [], [stat('couvreur châlons en champagne', '/couvreur', 2.94, 900)])
    expect(coverage).toMatchObject({ coveredBy: '/couvreur', sitePosition: 2.9 })
    expect(coverage.evidence[0]).toContain('position 2,9 sur /couvreur')
  })

  it('weighs every search of the subject: a rare one well placed does not carry it', () => {
    const coverage = cover('création site web sens', ['developpement de site internet sens'], [
      stat('developpement de site internet sens', '/seo-sens', 15, 14), stat('création site web sens', '/seo-sens', 35, 73),
    ])
    expect(coverage.coveredBy).toBeNull()
    expect(coverage.sitePosition).toBe(31.8)
  })

  it('ignores a handful of appearances', () => {
    expect(cover('démoussage toiture', [], [stat('démoussage toiture', '/', 2, 5)])).toEqual({ coveredBy: null, evidence: [], sitePosition: null })
  })

  it('says nothing of a town from another one', () => {
    expect(cover('agence seo sens', [], [stat('agence seo troyes', '/', 3, 300), stat('agence seo', '/', 3, 300)]).coveredBy).toBeNull()
  })

  it('is covered by the page whose own keyword or title is the subject', () => {
    expect(cover('zinguerie', [], [], [page('/zinguerie', 'Nos travaux', 'zinguerie')]).coveredBy).toBe('/zinguerie')
    const titled = cover('nettoyage toiture chalons', [], [], [page('/nettoyage-toiture-chalons', 'Nettoyage de toiture à Châlons-en-Champagne')])
    expect(titled.coveredBy).toBe('/nettoyage-toiture-chalons')
    expect(titled.evidence[0]).toContain('porte déjà')
  })

  it('tells « permis b » from « permis c », on Search Console and in a title', () => {
    expect(cover('permis c troyes', [], [stat('permis b troyes', '/permis-b', 3, 400)], [page('/permis-b', 'Permis B à Troyes')])).toEqual({ coveredBy: null, evidence: [], sitePosition: null })
    expect(cover('permis b troyes', [], [], [page('/permis-b', 'Permis B à Troyes')]).coveredBy).toBe('/permis-b')
  })

  it('does not take the page of the Marne for the one of Mairy-sur-Marne', () => {
    const marne = page('/couvreur-marne', 'Couvreur Marne pour travaux de toiture')
    expect(cover('couvreur Mairy-sur-Marne', [], [], [marne]).coveredBy).toBeNull()
    expect(cover('couvreur marne', [], [], [marne]).coveredBy).toBe('/couvreur-marne')
  })
})
