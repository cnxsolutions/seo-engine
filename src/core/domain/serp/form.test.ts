import { describe, expect, it } from 'vitest'
import { classifyResult, formOfResearch, readSerpForm } from './form'

const result = (url: string, title: string) => ({ url, title })

describe('classifyResult', () => {
  it('reads a directory from its host, whatever its title says', () => {
    expect(classifyResult(result('https://www.pagesjaunes.fr/annuaire/troyes-10/couvreurs', 'Les 10 meilleurs couvreurs à Troyes'))).toBe('annuaire')
    expect(classifyResult(result('https://www.starofservice.com/annuaire/couvreur/troyes', 'Couvreurs près de Troyes'))).toBe('annuaire')
    expect(classifyResult(result('https://exemple.fr/annuaire-artisans/couvreur', 'Couvreur'))).toBe('annuaire')
  })

  it('reads a product page from its address or its purchase words', () => {
    expect(classifyResult(result('https://www.amazon.fr/dp/B0ABC', 'Gouttière PVC 4 m'))).toBe('produit')
    expect(classifyResult(result('https://boutique-exemple.fr/produits/gouttiere-zinc', 'Gouttière zinc'))).toBe('produit')
    expect(classifyResult(result('https://exemple.fr/gouttiere', 'Acheter une gouttière en zinc, livraison gratuite'))).toBe('produit')
  })

  it('keeps the advice section of a shop a guide', () => {
    expect(classifyResult(result('https://www.leroymerlin.fr/conseils/gouttieres', 'Comment poser une gouttière'))).toBe('guide')
  })

  it('reads a list or a comparison from its title', () => {
    expect(classifyResult(result('https://blog-exemple.fr/outils-seo', 'Top 10 des outils SEO en 2026'))).toBe('liste')
    expect(classifyResult(result('https://exemple.fr/comparatif-cms', 'Comparatif : WordPress vs Wix'))).toBe('liste')
    expect(classifyResult(result('https://exemple.fr/agences', 'Les meilleures agences web de Reims'))).toBe('liste')
    // Relevés sur de vraies SERP (recette M2c, 23/12).
    expect(classifyResult(result('https://exemple.fr/clients', 'Trouver des clients gratuitement : 30 méthodes concrètes'))).toBe('liste')
    expect(classifyResult(result('https://exemple.fr/chantiers', 'Meilleurs sites pour trouver des chantiers en 2026'))).toBe('liste')
  })

  it('reads a guide from its title, its section or its date', () => {
    expect(classifyResult(result('https://exemple.fr/demoussage', "Qu'est-ce que le démoussage d'une toiture ?"))).toBe('guide')
    expect(classifyResult(result('https://exemple.fr/toiture', "Prix d'une toiture au m² en 2026"))).toBe('guide')
    expect(classifyResult(result('https://exemple.fr/blog/toiture-zinc', 'Toiture en zinc'))).toBe('guide')
    expect(classifyResult(result('https://exemple.fr/2025/04/toiture-zinc', 'Toiture en zinc'))).toBe('guide')
    expect(classifyResult(result('https://fr.wikipedia.org/wiki/Toiture', 'Toiture — Wikipédia'))).toBe('guide')
  })

  it('takes anything else for a business page', () => {
    expect(classifyResult(result('https://couvreur-exemple.fr/', 'Couvreur à Troyes | Entreprise Exemple'))).toBe('service')
    expect(classifyResult(result('https://agence-exemple.fr/referencement-troyes', 'Agence SEO Troyes – Prix et devis'))).toBe('service')
  })

  it('classifies neither a video, a social network nor an unreadable address', () => {
    expect(classifyResult(result('https://www.youtube.com/watch?v=abc', 'Comment poser une gouttière'))).toBeNull()
    expect(classifyResult(result('https://fr.linkedin.com/company/exemple', 'Exemple'))).toBeNull()
    expect(classifyResult(result('https://fr.jooble.org/emploi-preparateur/Epernay', 'Emploi Preparateur e-commerce Épernay'))).toBeNull()
    expect(classifyResult(result('pas une adresse', 'Guide'))).toBeNull()
  })
})

describe('readSerpForm', () => {
  const guides = [1, 2, 3, 4].map((n) => result(`https://site${n}.fr/blog/sujet`, 'Sujet'))
  const services = [1, 2].map((n) => result(`https://entreprise${n}.fr/`, 'Entreprise'))

  it('names the format holding the top 10', () => {
    const reading = readSerpForm([...guides, ...services])
    expect(reading).toMatchObject({ dominant: 'guide', classified: 6 })
    expect(reading?.counts).toMatchObject({ guide: 4, service: 2 })
  })

  it('names none on a tie or a thin lead', () => {
    expect(readSerpForm([...guides.slice(0, 2), ...services])?.dominant).toBeNull()
    expect(readSerpForm(guides.slice(0, 2))?.dominant).toBeNull()
  })

  it('counts only the first ten results, and only those it can classify', () => {
    const videos = [1, 2, 3].map((n) => result(`https://www.youtube.com/watch?v=${n}`, 'Vidéo'))
    const reading = readSerpForm([...videos, ...guides.slice(0, 3), ...services.slice(0, 1)])
    expect(reading).toMatchObject({ dominant: 'guide', classified: 4 })
    expect(readSerpForm([...services, ...services, ...services, ...services, ...services, ...guides])?.counts.guide).toBe(0)
  })

  it('returns null when nothing can be classified', () => {
    expect(readSerpForm([])).toBeNull()
    expect(readSerpForm([result('https://www.youtube.com/watch?v=1', 'Vidéo')])).toBeNull()
  })
})

describe('formOfResearch', () => {
  const engine = (name: 'google' | 'bing', urls: string[]) => ({
    engine: name,
    fetchedAt: '2026-12-23',
    questions: [],
    relatedSearches: [],
    topResults: urls.map((url, index) => ({ position: index + 1, title: 'Sujet', url })),
  })
  const blog = [1, 2, 3].map((n) => `https://site${n}.fr/blog/sujet`)
  const shops = [1, 2, 3].map((n) => `https://boutique${n}.fr/produits/sujet`)

  it("reads Google's top 10 first", () => {
    expect(formOfResearch({ google: engine('google', blog), bing: engine('bing', shops) })?.dominant).toBe('guide')
  })

  it("falls back on Bing's when Google did not answer or showed nothing classifiable", () => {
    expect(formOfResearch({ google: null, bing: engine('bing', shops) })?.dominant).toBe('produit')
    expect(formOfResearch({ google: engine('google', ['https://www.youtube.com/watch?v=1']), bing: engine('bing', shops) })?.dominant).toBe('produit')
  })

  it('returns null without any reading', () => {
    expect(formOfResearch({ google: null, bing: null })).toBeNull()
  })
})
