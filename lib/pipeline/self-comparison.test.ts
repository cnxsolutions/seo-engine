// ─────────────────────────────────────────────────────────────────────────────
// GEN-1 — une page n'est jamais comparée à elle-même
// ─────────────────────────────────────────────────────────────────────────────
//
// Le 07/12/2026, une page « coiffeur » a été refusée juste avant publication
// comme doublon… d'elle-même. La tâche de publication relit l'inventaire du
// site, et à ce moment la ligne de CETTE génération y porte déjà son adresse,
// son titre et son mot-clé : elle revenait parmi les voisines, identique en
// tout. Seule la ligne de la génération contrôlée doit sortir — une autre page,
// même à la même adresse, reste une vraie comparaison.

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GeneratedPage } from '@/lib/ai/openai'
import type { InventoryEntry, SiteInventory } from '@/src/core/domain/existing/inventory'
import type { GateInput } from './gate'

const seen: GateInput[] = []

vi.mock('./gate', async (importOriginal) => {
  const real = await importOriginal<typeof import('./gate')>()
  return {
    ...real,
    runValidationGate: (input: GateInput) => {
      seen.push(input)
      return real.runValidationGate(input)
    },
  }
})

// The neighbours are the whole inventory: no embedding, no network. What is
// under test is the choice made AFTER the lookup.
vi.mock('@/lib/existing/inventory', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/existing/inventory')>()
  return {
    ...real,
    nearestExistingEntries: async (_siteId: string, _keyword: string, inventory: SiteInventory) => [...inventory.entries],
  }
})

const { runPrePublishGate } = await import('./index')

afterEach(() => {
  seen.length = 0
})

const GENERATION_ID = 'gen-coiffeur'
const PATH = '/coiffeur-troyes'

function page(): GeneratedPage {
  return {
    title: 'Coiffeur à Troyes : coupe, couleur et soins',
    metaDescription:
      'Un salon de coiffure à Troyes pour la coupe, la couleur et les soins, sur rendez-vous, avec des conseils adaptés à chaque type de cheveux.',
    focusKeyword: 'coiffeur troyes',
    slug: 'coiffeur-troyes',
    htmlContent: '<h1>Coiffeur à Troyes</h1><p>Texte.</p>',
    estimatedWordCount: 3,
  } as GeneratedPage
}

function entry(over: Partial<InventoryEntry>): InventoryEntry {
  const p = page()
  return {
    path: PATH,
    url: '',
    title: p.title,
    metaDescription: p.metaDescription,
    focusKeyword: p.focusKeyword,
    canonicalPath: null,
    noindex: false,
    body: '',
    bodyIsExcerpt: false,
    origin: 'engine',
    coversTopic: true,
    observedAt: '2026-12-07T08:00:00.000Z',
    ...over,
  }
}

function inventoryOf(entries: InventoryEntry[]): SiteInventory {
  return {
    siteId: 'site-1',
    entries,
    takenPaths: new Set(entries.map((e) => e.path)),
    freshness: { state: 'fresh', lastCrawledAt: '2026-12-06T10:00:00.000Z', ageDays: 1 },
    crawledCount: 1,
    publishedCount: 0,
    truncated: false,
  }
}

function gate(entries: InventoryEntry[]) {
  return runPrePublishGate({
    page: page(),
    generationId: GENERATION_ID,
    pageType: 'child',
    siteId: 'site-1',
    siteUrl: 'https://salon.example',
    inventory: inventoryOf(entries),
  })
}

describe('le contrôle avant publication (GEN-1)', () => {
  it('ne compare pas la page à sa propre ligne de génération', async () => {
    await gate([entry({ generationId: GENERATION_ID })])

    expect(seen[0].identity).toEqual([])
    expect(seen[0].existingContents).toEqual([])
  })

  it('compare toujours une autre génération au même titre', async () => {
    await gate([
      entry({ generationId: GENERATION_ID }),
      entry({ generationId: 'gen-autre', path: '/coiffure-troyes', url: 'https://salon.example/coiffure-troyes/' }),
    ])

    expect(seen[0].identity?.map((c) => c.entryPath)).toEqual(['/coiffure-troyes'])
  })

  it('compare toujours une page explorée à la même adresse : c est une vraie collision', async () => {
    await gate([entry({ origin: 'crawl', generationId: undefined, url: 'https://salon.example/coiffeur-troyes/' })])

    expect(seen[0].identity?.map((c) => c.entryPath)).toEqual([PATH])
    expect(seen[0].identity?.[0].pathCollision).toBe(true)
  })
})
