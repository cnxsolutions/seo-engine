// ─────────────────────────────────────────────────────────────────────────────
// Sujet de remplacement — tests (L13)
// SEO Engine - Planning
// ─────────────────────────────────────────────────────────────────────────────
//
// Les deux refus du 11/12 qui ont fait naitre ce lot, sur le site de CNX
// (campagne nationale « leads artisans ») :
//   11:33 CANNIBALIZATION       meme requete que /obtenir-leads-travaux-qualifies (68 %)
//   11:34 TITLE_NEAR_DUPLICATE  titre de /generation-leads-artisans-strategies (85 %)
// Ces tests verrouillent ce qui dit qu'un SUJET est pris, avant et apres la redaction.

import { describe, expect, it } from 'vitest'
import type { InventoryEntry, SiteInventory } from '@/src/core/domain/existing/inventory'
import {
  subjectReplacedNote,
  subjectTakenCodes,
  takenBeforeWriting,
  takenSubjectReason,
  type TakenSubject,
} from './replacement-subject'

// ─── Fixtures ───────────────────────────────────────────────────────────────

function entry(overrides: Partial<InventoryEntry> = {}): InventoryEntry {
  return {
    path: '/generation-leads-artisans-strategies',
    url: 'https://cnx-solutions.fr/generation-leads-artisans-strategies',
    title: 'Génération de leads pour artisans : stratégies efficaces',
    metaDescription: null,
    focusKeyword: 'génération leads artisans',
    canonicalPath: null,
    noindex: false,
    body: '',
    bodyIsExcerpt: true,
    origin: 'engine',
    coversTopic: true,
    observedAt: '2026-12-10T00:00:00.000Z',
    ...overrides,
  }
}

const STRATEGIES = entry()
const TRAVAUX = entry({
  path: '/obtenir-leads-travaux-qualifies',
  url: 'https://cnx-solutions.fr/obtenir-leads-travaux-qualifies',
  title: 'Obtenir des leads travaux qualifiés',
  focusKeyword: 'obtenir leads travaux qualifiés',
})
const HOME = entry({ path: '/', url: 'https://cnx-solutions.fr/', title: 'CNX Solutions | Agence web et leads artisans', focusKeyword: null })

function inventory(entries: readonly InventoryEntry[]): SiteInventory {
  return {
    siteId: 'site-cnx',
    entries,
    takenPaths: new Set(entries.map(item => item.path)),
    freshness: { state: 'fresh', lastCrawledAt: '2026-12-10T00:00:00.000Z', ageDays: 1 },
    crawledCount: entries.length,
    publishedCount: 0,
    truncated: false,
  }
}

const SITE = inventory([HOME, STRATEGIES, TRAVAUX])

const TITLE_TAKEN: TakenSubject = {
  keyword: 'génération de leads pour artisans du bâtiment',
  codes: ['TITLE_NEAR_DUPLICATE'],
  pages: ['/generation-leads-artisans-strategies'],
}

// ─── Quand le sujet est pris ────────────────────────────────────────────────

describe('subjectTakenCodes', () => {
  it('lit les codes de sujet pris, meme derriere « Refusée après N tentatives »', () => {
    expect(subjectTakenCodes([
      'Refusée après 3 tentatives : TITLE_NEAR_DUPLICATE: Titre quasi identique a celui de /generation-leads-artisans-strategies (85 %)',
    ])).toEqual(['TITLE_NEAR_DUPLICATE'])
    expect(subjectTakenCodes([
      'Refusée après 2 tentatives : CANNIBALIZATION: Meme requete visee que /obtenir-leads-travaux-qualifies (68 %)',
      'SLUG_COLLISION: adresse prise',
      'CANNIBALIZATION: encore',
    ])).toEqual(['CANNIBALIZATION', 'SLUG_COLLISION'])
  })

  it("ignore un refus sur la facon d'ecrire : une reecriture le corrige, pas un autre sujet", () => {
    expect(subjectTakenCodes(['Refusée après 3 tentatives : SOURCES: aucune source', 'SCANNABLE: trop dense'])).toEqual([])
    expect(subjectTakenCodes([])).toEqual([])
  })
})

describe('le motif, en clair', () => {
  it('nomme le sujet, la page qui le couvre et ce qui l a montre, sans code interne', () => {
    expect(takenSubjectReason(TITLE_TAKEN)).toBe(
      '« génération de leads pour artisans du bâtiment » est déjà couvert par /generation-leads-artisans-strategies (titre quasi identique).'
    )
    expect(subjectReplacedNote(TITLE_TAKEN, 'acheter des leads travaux')).toBe(
      'Sujet remplacé : « génération de leads pour artisans du bâtiment » est déjà couvert par ' +
        '/generation-leads-artisans-strategies (titre quasi identique). Nouvelle requête : « acheter des leads travaux ».'
    )
  })

  it("sans page nommee, le dit sans l'inventer", () => {
    expect(takenSubjectReason({ keyword: 'x y', codes: ['CANNIBALIZATION'], pages: [] }))
      .toBe('« x y » est déjà couvert sur le site (même requête).')
  })
})

// ─── Avant de rediger ───────────────────────────────────────────────────────

describe('takenBeforeWriting', () => {
  const check = (keyword: string, overrides: Partial<Parameters<typeof takenBeforeWriting>[0]> = {}) =>
    takenBeforeWriting({ keyword, city: '', cityNames: [], inventory: SITE, brand: 'CNX Solutions', ...overrides })

  it('voit une page parue depuis le plan qui declare le meme mot-cle', () => {
    expect(check('obtenir des leads travaux qualifiés')).toEqual({
      keyword: 'obtenir des leads travaux qualifiés',
      codes: ['CANNIBALIZATION'],
      pages: ['/obtenir-leads-travaux-qualifies'],
    })
  })

  it('voit une page dont le titre vise deja le mot-cle', () => {
    expect(check('stratégies génération leads artisans')?.pages).toEqual(['/generation-leads-artisans-strategies'])
  })

  it('laisse passer un sujet libre', () => {
    expect(check('acheter des leads travaux')).toBeNull()
  })

  it("n'est jamais sa propre rivale, et ignore une page qui ne couvre pas son sujet", () => {
    const own = entry({ path: '/obtenir-leads-travaux-qualifies', focusKeyword: 'obtenir leads travaux qualifiés', generationId: 'gen-1' })
    const failed = entry({ path: '/autre', focusKeyword: 'obtenir leads travaux qualifiés', coversTopic: false })
    const site = inventory([HOME, own, failed])
    expect(check('obtenir leads travaux qualifiés', { inventory: site, ownGenerationId: 'gen-1' })).toBeNull()
    expect(check('obtenir leads travaux qualifiés', { inventory: site })).not.toBeNull()
  })
})
