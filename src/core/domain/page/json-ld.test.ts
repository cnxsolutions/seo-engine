import { describe, expect, it } from 'vitest'
import { normalizeOfferFields } from '../offer/profile'
import { NO_SCHEMA, buildPageSchemas, homeUrl, pageUrl, type PageSchemaInput } from './json-ld'

const base: PageSchemaInput = {
  siteUrl: 'https://plomberie-martin.test/blog/',
  slug: 'debouchage-canalisation-troyes',
  title: 'Débouchage de canalisation à Troyes : que faire ?',
  metaDescription: 'Canalisation bouchée à Troyes : les gestes qui suffisent, et quand appeler un plombier.',
  businessName: 'Plomberie Martin',
  city: 'Troyes',
  datePublished: '2026-12-23',
  dateModified: '2026-12-23',
  faqItems: [
    { q: 'Combien de temps dure un débouchage ?', a: 'En général moins d’une heure.' },
    { q: 'Faut-il <strong>vider</strong> l&rsquo;évier avant ?', a: '<p>Oui, si possible.</p>' },
  ],
}

const parse = (json: string) => JSON.parse(json) as Record<string, unknown>

describe('adresses', () => {
  it('ramene le site a son origine, avec sa barre finale', () => {
    expect(homeUrl('https://plomberie-martin.test/blog/')).toBe('https://plomberie-martin.test/')
    expect(homeUrl('https://plomberie-martin.test')).toBe('https://plomberie-martin.test/')
    expect(pageUrl('https://plomberie-martin.test/', '/debouchage/')).toBe('https://plomberie-martin.test/debouchage')
  })
})

describe('buildPageSchemas — FAQPage', () => {
  it('reprend les questions de la page mot pour mot, sans balise ni entite', () => {
    const faq = parse(buildPageSchemas(base).faqPage)
    expect(faq['@type']).toBe('FAQPage')
    expect(faq.mainEntity).toEqual([
      { '@type': 'Question', name: 'Combien de temps dure un débouchage ?', acceptedAnswer: { '@type': 'Answer', text: 'En général moins d’une heure.' } },
      { '@type': 'Question', name: 'Faut-il vider l’évier avant ?', acceptedAnswer: { '@type': 'Answer', text: 'Oui, si possible.' } },
    ])
  })

  it('ne produit aucun FAQPage sans question complete', () => {
    expect(buildPageSchemas({ ...base, faqItems: [] }).faqPage).toBe(NO_SCHEMA)
    expect(buildPageSchemas({ ...base, faqItems: [{ q: 'Une question ?', a: '' }] }).faqPage).toBe(NO_SCHEMA)
  })
})

describe('buildPageSchemas — entreprise', () => {
  it('une entreprise locale sans fiche Google : sa ville, ni adresse ni telephone', () => {
    const business = parse(buildPageSchemas(base).localBusiness)
    expect(business).toEqual({
      '@context': 'https://schema.org',
      '@type': 'LocalBusiness',
      name: 'Plomberie Martin',
      url: 'https://plomberie-martin.test/',
      areaServed: [{ '@type': 'Place', name: 'Troyes' }],
    })
  })

  it('les zones et les services de la fiche offre, l adresse et le telephone de la fiche Google', () => {
    const offer = normalizeOfferFields({
      services: [{ name: 'Débouchage', description: 'Furet et hydrocurage.' }, { name: 'Recherche de fuite' }],
      areas: ['Troyes', 'Sainte-Savine'],
    })
    const business = parse(buildPageSchemas({ ...base, offer, gbp: { address: '1 rue des Tests, 10000 Troyes', phone: '03 25 00 00 00' } }).localBusiness)
    expect(business.areaServed).toEqual([{ '@type': 'Place', name: 'Troyes' }, { '@type': 'Place', name: 'Sainte-Savine' }])
    expect(business.address).toBe('1 rue des Tests, 10000 Troyes')
    expect(business.telephone).toBe('03 25 00 00 00')
    expect(business.hasOfferCatalog).toEqual({
      '@type': 'OfferCatalog',
      name: 'Services',
      itemListElement: [
        { '@type': 'Offer', itemOffered: { '@type': 'Service', name: 'Débouchage', description: 'Furet et hydrocurage.' } },
        { '@type': 'Offer', itemOffered: { '@type': 'Service', name: 'Recherche de fuite' } },
      ],
    })
  })

  it('une activite nationale est une Organization, sans lieu', () => {
    const business = parse(buildPageSchemas({ ...base, city: '' }).localBusiness)
    expect(business['@type']).toBe('Organization')
    expect(business).not.toHaveProperty('areaServed')
    expect(business).not.toHaveProperty('address')
  })
})

describe('buildPageSchemas — fil d Ariane et article', () => {
  it('accueil, page mere s il y en a une, puis la page', () => {
    const plain = parse(buildPageSchemas(base).breadcrumb)
    expect(plain.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Accueil', item: 'https://plomberie-martin.test/' },
      { '@type': 'ListItem', position: 2, name: base.title, item: 'https://plomberie-martin.test/debouchage-canalisation-troyes' },
    ])
    const child = parse(buildPageSchemas({ ...base, parent: { title: 'Plombier à Troyes', slug: 'plombier-troyes' } }).breadcrumb)
    expect((child.itemListElement as unknown[])).toHaveLength(3)
    expect((child.itemListElement as Array<Record<string, unknown>>)[1]).toMatchObject({ position: 2, name: 'Plombier à Troyes', item: 'https://plomberie-martin.test/plombier-troyes' })
  })

  it('un Article signe par l entreprise, date, en francais', () => {
    const article = parse(buildPageSchemas(base).article)
    expect(article).toMatchObject({
      '@type': 'Article',
      headline: base.title,
      description: base.metaDescription,
      author: { '@type': 'Organization', name: 'Plomberie Martin' },
      publisher: { '@type': 'Organization', name: 'Plomberie Martin' },
      datePublished: '2026-12-23',
      dateModified: '2026-12-23',
      inLanguage: 'fr-FR',
      mainEntityOfPage: { '@type': 'WebPage', '@id': 'https://plomberie-martin.test/debouchage-canalisation-troyes' },
    })
  })

  it('coupe un titre trop long au mot', () => {
    const title = `${'Débouchage de canalisation '.repeat(6)}à Troyes`
    const headline = parse(buildPageSchemas({ ...base, title }).article).headline as string
    expect(headline.length).toBeLessThanOrEqual(110)
    expect(title.startsWith(headline)).toBe(true)
    expect(headline.endsWith(' ')).toBe(false)
  })
})

describe('buildPageSchemas — sortie dans un <script>', () => {
  it('echappe « < » : un nom de service ne ferme jamais la balise', () => {
    const offer = normalizeOfferFields({ services: [{ name: 'Audit </script><script>alert(1)</script>' }] })
    const schemas = buildPageSchemas({ ...base, offer })
    for (const json of Object.values(schemas)) expect(json).not.toContain('<')
    const business = parse(schemas.localBusiness)
    expect(JSON.stringify(business)).toContain('Audit </script>')
  })
})
