// ─────────────────────────────────────────────────────────────────────────────
// Sujet de remplacement — tests (L13)
// SEO Engine - Planning
// ─────────────────────────────────────────────────────────────────────────────
//
// Les deux refus du 11/12 qui ont fait naitre ce lot, sur le site de CNX
// (campagne nationale « leads artisans ») :
//   11:33 CANNIBALIZATION       meme requete que /obtenir-leads-travaux-qualifies (68 %)
//   11:34 TITLE_NEAR_DUPLICATE  titre de /generation-leads-artisans-strategies (85 %)
// Ces tests verrouillent ce que le creneau en fait : il choisit une requete que
// le site ne couvre pas encore, du metier, et assez loin de la page qui a bloque
// pour ne pas redonner le meme titre.

import { describe, expect, it } from 'vitest'
import type { InventoryEntry, SiteInventory } from '@/src/core/domain/existing/inventory'
import { keywordGuardsOf } from './distinct-angle'
import {
  BLOCKING_PAGE_MAX_SHARE,
  blockingAvoidedPage,
  replacementCandidates,
  subjectReplacedNote,
  subjectTakenCodes,
  takenBeforeWriting,
  takenSubjectReason,
  type ReplacementCandidatesInput,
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

/** Les mots du metier de la campagne, tels que businessWordsOf les rend (forme queryTokens). */
const TRADE = new Set(['generation', 'lead', 'artisan', 'site', 'internet', 'agence', 'web', 'chantier'])

const TITLE_TAKEN: TakenSubject = {
  keyword: 'génération de leads pour artisans du bâtiment',
  codes: ['TITLE_NEAR_DUPLICATE'],
  pages: ['/generation-leads-artisans-strategies'],
  research: {
    relatedSearches: [
      'leads artisans btp',
      'acheter des leads travaux',
      'comment trouver des chantiers artisan',
      'meteo paris',
    ],
    suggestions: ['génération de leads artisans gratuit'],
    questions: ['Comment trouver des clients quand on est artisan ?'],
  },
}

function input(overrides: Partial<ReplacementCandidatesInput> = {}): ReplacementCandidatesInput {
  return {
    taken: TITLE_TAKEN,
    tried: [],
    sources: { emergingQueries: [], planSuggestions: [] },
    businessWords: TRADE,
    city: '',
    cityNames: [],
    inventory: SITE,
    guards: keywordGuardsOf(['génération leads artisans', 'obtenir leads travaux qualifiés'], null),
    avoid: blockingAvoidedPage(TITLE_TAKEN, SITE),
    brand: 'CNX Solutions',
    limit: 10,
    ...overrides,
  }
}

const keywords = (candidates: ReadonlyArray<{ keyword: string }>) => candidates.map(candidate => candidate.keyword)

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

// ─── Les requetes candidates ────────────────────────────────────────────────

describe('replacementCandidates — le refus du 11/12 a 11:34', () => {
  it('garde les requetes libres du metier, dans l ordre des sources', () => {
    const candidates = replacementCandidates(input())
    expect(candidates).toEqual([
      { keyword: 'acheter des leads travaux', source: 'recherche' },
      { keyword: 'comment trouver des chantiers artisan', source: 'recherche' },
      { keyword: 'Comment trouver des clients quand on est artisan', source: 'questions' },
    ])
  })

  it('ecarte une requete qui reprend plus de la moitie du titre de la page qui a bloque', () => {
    // « leads artisans btp » : 2 mots sur 3 dans « Génération de leads pour artisans… ».
    // « génération de leads artisans gratuit » : 3 sur 4. Les deux redonneraient le meme titre.
    expect(BLOCKING_PAGE_MAX_SHARE).toBe(0.5)
    const kept = keywords(replacementCandidates(input()))
    expect(kept).not.toContain('leads artisans btp')
    expect(kept).not.toContain('génération de leads artisans gratuit')
  })

  it('ecarte une requete hors du metier, meme proposee par Google', () => {
    expect(keywords(replacementCandidates(input()))).not.toContain('meteo paris')
  })

  it('Search Console passe en premier : c est une demande mesuree', () => {
    const candidates = replacementCandidates(input({
      sources: { emergingQueries: ['devis site internet artisan'], planSuggestions: [] },
      limit: 2,
    }))
    expect(candidates).toEqual([
      { keyword: 'devis site internet artisan', source: 'search-console' },
      { keyword: 'acheter des leads travaux', source: 'recherche' },
    ])
  })

  it('puis les suggestions lues pour le plan, avant les questions', () => {
    const candidates = replacementCandidates(input({
      sources: {
        emergingQueries: [],
        planSuggestions: [{ query: 'site internet artisan', google: ['site internet artisan prix'], bing: [], fetchedAt: '2026-12-01' }],
      },
    }))
    expect(keywords(candidates)).toEqual([
      'acheter des leads travaux',
      'comment trouver des chantiers artisan',
      'site internet artisan prix',
      'Comment trouver des clients quand on est artisan',
    ])
  })

  it('ne revient jamais a un sujet deja abandonne par ce creneau', () => {
    const kept = keywords(replacementCandidates(input({ tried: ['acheter leads travaux'] })))
    expect(kept).not.toContain('acheter des leads travaux')
    expect(kept[0]).toBe('comment trouver des chantiers artisan')
  })

  it('ecarte une requete deja ciblee par une page du site ou par Search Console', () => {
    const kept = keywords(replacementCandidates(input({
      taken: { ...TITLE_TAKEN, research: { relatedSearches: ['obtenir des leads travaux qualifiés'], suggestions: [], questions: [] } },
    })))
    expect(kept).toEqual([])
  })

  it("ecarte une requete dont un TITRE du site fait deja son sujet, meme sans mot-cle declare", () => {
    const manual = entry({ path: '/chantiers-artisans', title: 'Trouver des chantiers : le guide des artisans', focusKeyword: null, origin: 'crawl' })
    const site = inventory([HOME, STRATEGIES, TRAVAUX, manual])
    const kept = keywords(replacementCandidates(input({ inventory: site })))
    expect(kept).not.toContain('comment trouver des chantiers artisan')
  })

  it('dedoublonne les requetes equivalentes, en gardant la premiere graphie', () => {
    const candidates = replacementCandidates(input({
      taken: {
        ...TITLE_TAKEN,
        research: { relatedSearches: ['acheter des leads travaux', 'acheter leads travaux'], suggestions: [], questions: [] },
      },
    }))
    expect(keywords(candidates)).toEqual(['acheter des leads travaux'])
  })

  it('ni un mot seul, ni une phrase', () => {
    const candidates = replacementCandidates(input({
      taken: {
        ...TITLE_TAKEN,
        research: {
          relatedSearches: ['artisan', 'agence web pour artisan qui veut trouver beaucoup plus de nouveaux clients chaque mois partout'],
          suggestions: [],
          questions: [],
        },
      },
    }))
    expect(candidates).toEqual([])
  })

  it('borne le nombre de candidates, et rend vide sans mots du metier', () => {
    expect(replacementCandidates(input({ limit: 1 }))).toHaveLength(1)
    expect(replacementCandidates(input({ limit: undefined }))).toHaveLength(3)
    expect(replacementCandidates(input({ businessWords: new Set() }))).toEqual([])
  })
})

describe('blockingAvoidedPage', () => {
  it('relit la page qui a bloque comme page a ne pas concurrencer', () => {
    expect(blockingAvoidedPage(TITLE_TAKEN, SITE)).toMatchObject({
      path: '/generation-leads-artisans-strategies',
      title: 'Génération de leads pour artisans : stratégies efficaces',
    })
  })

  it("null quand l'inventaire ne la connait pas", () => {
    expect(blockingAvoidedPage({ ...TITLE_TAKEN, pages: ['/inconnue'] }, SITE)).toBeNull()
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
