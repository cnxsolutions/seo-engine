// ─────────────────────────────────────────────────────────────────────────────
// Two keywords, one search? — tests
// SEO Engine - Planning
// ─────────────────────────────────────────────────────────────────────────────

import { describe, it, expect } from 'vitest'
import type { InventoryEntry, SiteInventory } from '@/src/core/domain/existing/inventory'
import {
  KEYWORD_EQUIVALENCE_THRESHOLD,
  keywordInContext,
  keywordsAreEquivalent,
  pageClaimingKeyword,
} from './distinct-angle'

const COMMUNES = ['Troyes', 'Sainte-Savine', 'Reims', 'Aube']

// ─── Fixtures ───────────────────────────────────────────────────────────────

function entry(overrides: Partial<InventoryEntry> = {}): InventoryEntry {
  return {
    path: '/plombier-troyes',
    url: 'https://exemple.fr/plombier-troyes',
    title: 'Plombier a Troyes',
    metaDescription: 'Plombier a Troyes, intervention rapide.',
    focusKeyword: 'plombier troyes',
    canonicalPath: null,
    noindex: false,
    body: 'Un corps de page deja en ligne.',
    bodyIsExcerpt: true,
    origin: 'crawl',
    coversTopic: true,
    observedAt: '2026-10-10T00:00:00.000Z',
    ...overrides,
  }
}

function inventory(entries: readonly InventoryEntry[]): SiteInventory {
  return {
    siteId: 'site-1',
    entries,
    takenPaths: new Set(entries.map(item => item.path)),
    freshness: { state: 'fresh', lastCrawledAt: '2026-10-10T00:00:00.000Z', ageDays: 7 },
    crawledCount: entries.length,
    publishedCount: 0,
    truncated: false,
  }
}

// ─── L'equivalence ──────────────────────────────────────────────────────────

describe('keywordsAreEquivalent', () => {
  it('ignore la casse, les accents, la ponctuation et les mots vides', () => {
    expect(keywordsAreEquivalent('Plombier à Troyes', 'plombier troyes', COMMUNES)).toBe(true)
    expect(keywordsAreEquivalent('Dépannage chauffe-eau', 'depannage chauffe eau', COMMUNES)).toBe(true)
    expect(keywordsAreEquivalent('le plombier pour les urgences', 'plombier urgence', COMMUNES)).toBe(true)
  })

  it("ignore l'ordre des mots et le pluriel en « s »", () => {
    expect(keywordsAreEquivalent('troyes plombier', 'plombier troyes', COMMUNES)).toBe(true)
    expect(keywordsAreEquivalent('plombiers troyes', 'plombier troyes', COMMUNES)).toBe(true)
  })

  it('retire les noms de communes : un mot-cle sans commune couvre sa variante localisee', () => {
    expect(keywordsAreEquivalent('plombier', 'plombier troyes', COMMUNES)).toBe(true)
    expect(keywordsAreEquivalent('plombier sainte-savine', 'plombier', COMMUNES)).toBe(true)
  })

  it("deux communes differentes nommees de part et d'autre font deux pages distinctes", () => {
    // C'est l'angle « autre commune de la campagne » que le prompt propose :
    // le juger equivalent ecarterait toutes les pages de commune d'un metier.
    expect(keywordsAreEquivalent('taxi troyes', 'taxi reims', COMMUNES)).toBe(false)
    expect(keywordsAreEquivalent('plombier Sainte-Savine', 'plombier troyes', COMMUNES)).toBe(false)
  })

  it(`applique le seuil de Jaccard ${KEYWORD_EQUIVALENCE_THRESHOLD}`, () => {
    // {renovation, salle, bain, complete, prix} contre ses 4 premiers : 4/5 = 0.8.
    expect(
      keywordsAreEquivalent('renovation salle de bain complete prix', 'renovation salle de bain complete', COMMUNES)
    ).toBe(true)
    // {renovation, salle, bain} contre {renovation, salle, bain, prix} : 3/4 = 0.75.
    expect(keywordsAreEquivalent('renovation salle de bain prix', 'renovation salle de bain', COMMUNES)).toBe(false)
  })

  it('une vraie sous-intention reste un autre sujet', () => {
    expect(keywordsAreEquivalent('plombier urgence troyes', 'plombier troyes', COMMUNES)).toBe(false)
    expect(keywordsAreEquivalent('debouchage canalisation troyes', 'plombier troyes', COMMUNES)).toBe(false)
  })

  it('un mot-cle vide ne vaut rien', () => {
    expect(keywordsAreEquivalent('', 'plombier troyes', COMMUNES)).toBe(false)
    expect(keywordsAreEquivalent('plombier troyes', '   ', COMMUNES)).toBe(false)
  })
})

describe('keywordInContext', () => {
  it("ajoute la commune du creneau a un mot-cle qui n'en nomme aucune", () => {
    expect(keywordInContext('plombier', 'Troyes', COMMUNES)).toBe('plombier Troyes')
  })

  it('laisse intact un mot-cle qui nomme deja une commune, meme une autre', () => {
    expect(keywordInContext('plombier troyes urgence', 'Troyes', COMMUNES)).toBe('plombier troyes urgence')
    expect(keywordInContext('plombier reims', 'Troyes', COMMUNES)).toBe('plombier reims')
  })

  it('ne touche a rien sans commune', () => {
    expect(keywordInContext('plombier', '', COMMUNES)).toBe('plombier')
  })
})

describe('pageClaimingKeyword — ce que le titre d une page vise deja', () => {
  // Les pages de cnx-solutions.fr telles que le plan du 02/12 les ignorait :
  // ecrites a la main, sans mot-cle principal.
  const CNX_COMMUNES = ['Troyes', 'Reims', 'Châlons-en-Champagne', 'Sens', 'Auxerre', 'Aube']
  const handWritten = (path: string, title: string) =>
    entry({ path, url: `https://cnx-solutions.fr${path}/`, title, focusKeyword: null, metaDescription: null })
  const SITE = inventory([
    handWritten('/', 'Agence web, SEO et IA à Troyes | CNX Solutions'),
    handWritten('/automatisation-ia-troyes', 'Agence IA et automatisation à Troyes | Agents IA pour PME'),
    handWritten('/agence-ia-seo-reims', 'Agence SEO et IA à Reims | Consultant SEO'),
    handWritten('/migration-de-site-la-checklist-seo', 'Migration de site : la checklist SEO qui évite la chute de trafic'),
  ])
  const claimed = (keyword: string) =>
    pageClaimingKeyword({ keyword, inventory: SITE, cityNames: CNX_COMMUNES, brand: 'CNX Solutions' })?.path ?? null

  it('voit /automatisation-ia-troyes/ derriere « agence IA », « agents IA » et « automatisation PME » a Troyes', () => {
    expect(claimed('agence IA à Troyes')).toBe('/automatisation-ia-troyes')
    expect(claimed('agents IA Troyes')).toBe('/automatisation-ia-troyes')
    expect(claimed('automatisation pour PME Troyes')).toBe('/automatisation-ia-troyes')
  })

  it('voit /agence-ia-seo-reims/ derriere « agence IA Reims »', () => {
    expect(claimed('agence IA Reims')).toBe('/agence-ia-seo-reims')
  })

  it("laisse passer un sujet que le titre ne promet pas, ou une autre commune", () => {
    expect(claimed('chatbot IA PME Troyes')).toBeNull()
    expect(claimed('automatisation des tâches Troyes')).toBeNull()
    expect(claimed('agents IA Sens')).toBeNull()
  })

  it("ne prend ni la page d'accueil ni un guide sans commune pour la page d'une commune", () => {
    // L'accueil promet « agence … IA a Troyes », mais il resume toute l'offre.
    expect(claimed('agence web Troyes')).toBeNull()
    // Le guide ne nomme aucune commune : il ne couvre pas une page locale.
    expect(claimed('migration de site Troyes')).toBeNull()
  })

  it('ignore un service cite dans une liste de titre', () => {
    const plumber = inventory([
      entry({ path: '/plombier-troyes-services', title: 'Plombier Troyes : dépannage, débouchage, chauffe-eau', focusKeyword: null }),
    ])
    expect(pageClaimingKeyword({ keyword: 'débouchage Troyes', inventory: plumber, cityNames: COMMUNES })).toBeNull()
  })

  it('ignore une page desindexee, canonisee ailleurs ou qui n a pas couvert son sujet', () => {
    for (const overrides of [{ noindex: true }, { canonicalPath: '/ailleurs' }, { coversTopic: false }]) {
      const site = inventory([entry({ title: 'Plombier à Troyes', focusKeyword: null, ...overrides })])
      expect(pageClaimingKeyword({ keyword: 'plombier Troyes', inventory: site, cityNames: COMMUNES })).toBeNull()
    }
  })
})
