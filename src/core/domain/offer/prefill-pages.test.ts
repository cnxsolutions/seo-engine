import { describe, expect, it } from 'vitest'
import { PREFILL_EXCERPT_CHARS, pickPrefillPages, type PrefillPageRow } from './prefill-pages'

function row(path: string, patch: Partial<PrefillPageRow> = {}): PrefillPageRow {
  return {
    path,
    url: `https://exemple.fr${path}`,
    title: `Titre ${path}`,
    meta_description: null,
    h1: null,
    h2s: [],
    content_excerpt: 'Texte de la page.',
    origin: 'crawl',
    generation_id: null,
    robots_noindex: false,
    ...patch,
  }
}

const NO_ENGINE = new Set<string>()

describe('pickPrefillPages', () => {
  it('met l accueil en tete, puis les pages de l activite de la campagne', () => {
    const pages = pickPrefillPages(
      [
        row('/blog/actualite-2025', { title: 'Nos vœux' }),
        row('/couvreur-chalons', { title: 'Couvreur à Châlons-en-Champagne' }),
        row('/'),
        row('/plomberie', { title: 'Plomberie' }),
      ],
      { campaignTerms: ['couvreur', 'toiture'], enginePaths: NO_ENGINE },
    )
    expect(pages.map((page) => page.path)).toEqual(['/', '/couvreur-chalons', '/plomberie', '/blog/actualite-2025'])
  })

  it('prefere les pages ou une entreprise met ses faits', () => {
    const pages = pickPrefillPages([row('/conseils-divers'), row('/a-propos'), row('/nos-realisations')], {
      campaignTerms: [],
      enginePaths: NO_ENGINE,
    })
    expect(pages.map((page) => page.path).slice(0, 2).sort()).toEqual(['/a-propos', '/nos-realisations'])
  })

  it('ne lit jamais une page ecrite par le moteur', () => {
    const pages = pickPrefillPages(
      [
        row('/couvreur-fagnieres', { origin: 'engine' }),
        row('/prix-horaire-artisan', { generation_id: 'g1' }),
        row('/alternative-couvreur'),
        row('/'),
      ],
      { campaignTerms: ['couvreur'], enginePaths: new Set(['/alternative-couvreur']) },
    )
    expect(pages.map((page) => page.path)).toEqual(['/'])
  })

  it('ecarte les pages legales, desindexees ou vides', () => {
    const pages = pickPrefillPages(
      [
        row('/mentions-legales'),
        row('/politique-de-confidentialite'),
        row('/plan-du-site'),
        row('/cgv'),
        row('/archive', { robots_noindex: true }),
        row('/vide', { title: null, content_excerpt: null }),
        row('/contact'),
      ],
      { campaignTerms: [], enginePaths: NO_ENGINE },
    )
    expect(pages.map((page) => page.path)).toEqual(['/contact'])
  })

  it('ne prend que deux pages d une meme rubrique de pages modeles', () => {
    const pages = pickPrefillPages(
      [
        row('/v/service-az', { title: 'AZ — Prestations' }),
        row('/v/service-brabra', { title: 'Brabra — Prestations' }),
        row('/v/service-coffee', { title: 'Coffee — Prestations' }),
        row('/demo'),
        row('/tarifs'),
      ],
      { campaignTerms: ['prestations'], enginePaths: NO_ENGINE },
    )
    expect(pages.filter((page) => page.path.startsWith('/v/'))).toHaveLength(2)
    expect(pages.map((page) => page.path)).toEqual(expect.arrayContaining(['/demo', '/tarifs']))
  })

  it('reconnait une famille de pages modeles au premier niveau', () => {
    const pages = pickPrefillPages(
      [row('/boutiques-lyon'), row('/boutiques-nice'), row('/boutiques-paris'), row('/tarifs'), row('/services')],
      { campaignTerms: [], enginePaths: NO_ENGINE },
    )
    expect(pages.filter((page) => page.path.startsWith('/boutiques-'))).toHaveLength(2)
    expect(pages).toHaveLength(4)
  })

  it('ecarte les pages de compte', () => {
    const pages = pickPrefillPages([row('/auth/login'), row('/mon-compte'), row('/')], { campaignTerms: [], enginePaths: NO_ENGINE })
    expect(pages.map((page) => page.path)).toEqual(['/'])
  })

  it('borne le nombre de pages et la longueur de chaque extrait', () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(`/page${i}`, { content_excerpt: 'mot '.repeat(1000) }))
    // Des pages d'un seul mot : chacune est sa propre rubrique.
    const pages = pickPrefillPages(rows, { campaignTerms: [], enginePaths: NO_ENGINE, max: 5 })
    expect(pages).toHaveLength(5)
    expect(pages.every((page) => page.excerpt.length <= PREFILL_EXCERPT_CHARS)).toBe(true)
  })

  it('normalise l adresse : une racine vide est l accueil', () => {
    const [home] = pickPrefillPages([row('')], { campaignTerms: [], enginePaths: NO_ENGINE })
    expect(home.path).toBe('/')
  })
})
