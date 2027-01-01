import { describe, expect, it } from 'vitest'
import type { GuardedFetchOptions, GuardedResponse } from '@/src/adapters/infrastructure/http/guarded-fetch'
import { BlockedRequestError } from '@/src/adapters/infrastructure/http/guarded-fetch'
import { auditShop, auditSite, READER_USER_AGENT, readHomeWords, readSite, readSiteWords, type SiteReaderDeps } from './site-reader'

// The network of these tests: a URL answers what the table says; anything else
// is a connection that never answers. Each request is recorded.

type Answer = Partial<GuardedResponse> | Error

function network(table: Record<string, Answer>, clock: { now: number } = { now: 0 }) {
  const asked: string[] = []
  const deps: SiteReaderDeps = {
    fetch: async (url: string, options: GuardedFetchOptions) => {
      asked.push(url)
      expect(options.userAgent).toBe(READER_USER_AGENT)
      const answer = table[url]
      if (answer === undefined) throw new Error('ECONNREFUSED')
      if (answer instanceof Error) throw answer
      return { url, status: 200, contentType: 'text/html; charset=utf-8', body: '', truncated: false, ...answer }
    },
    now: () => clock.now,
  }
  return { deps, asked }
}

const words = (count: number) => Array.from({ length: count }, (_, i) => `mot${i}`).join(' ')
const HOME = `<title>Plomberie Dulac à Troyes</title><meta name="viewport" content="width=device-width">
  <a href="/realisations">Réalisations</a><a href="/services">Services</a><a href="/zones">Zones</a>
  <a href="/contact">Contact</a><a href="/mentions-legales">Mentions légales</a>
  <p>Plomberie Dulac, votre plombier à Troyes. ${words(400)}</p>`
const DULAC = { name: 'PLOMBERIE DULAC', street: '12 B AVENUE PASTEUR', postalCode: '10000', city: 'TROYES' }
const LEGAL = '<p>Plomberie Dulac SARL — SIREN 912 345 675 — contact&#64;plomberie-dulac.fr — hébergeur : webmaster@hebergeur.com</p>'
const ROBOTS_OPEN = { status: 200, contentType: 'text/plain', body: 'User-agent: *\nDisallow: /wp-admin/' }

describe('readSite', () => {
  it('lit l accueil puis les mentions legales, et s arrete des qu il tient un SIREN et une adresse', async () => {
    const { deps, asked } = network({
      'https://plomberie-dulac.fr/robots.txt': ROBOTS_OPEN,
      'https://plomberie-dulac.fr/': { body: HOME },
      'https://plomberie-dulac.fr/mentions-legales': { body: LEGAL },
      'https://plomberie-dulac.fr/contact': { body: '<p>jean@plomberie-dulac.fr</p>' },
    })
    const reading = await readSite('plomberie-dulac.fr', DULAC, deps)
    expect(reading).toEqual({
      siteClass: 'correct',
      siteUrl: 'https://plomberie-dulac.fr/',
      sirensFound: ['912345675'],
      email: { email: 'contact@plomberie-dulac.fr', page: 'https://plomberie-dulac.fr/mentions-legales' },
      nameSeen: true,
      addressSeen: false,
    })
    expect(asked).not.toContain('https://plomberie-dulac.fr/contact')
  })

  it('sans SIREN sur le site, cherche l adresse du siege sur l accueil et les pages d information', async () => {
    const { deps } = network({
      'https://plomberie-dulac.fr/robots.txt': ROBOTS_OPEN,
      'https://plomberie-dulac.fr/': { body: HOME },
      'https://plomberie-dulac.fr/contact': { body: '<p>12 bis, av. Pasteur<br>10000 Troyes — contact@plomberie-dulac.fr</p>' },
    })
    expect(await readSite('plomberie-dulac.fr', DULAC, deps)).toMatchObject({ sirensFound: [], nameSeen: true, addressSeen: true })
  })

  it('sans entreprise donnee, ne dit rien du nom ni de l adresse', async () => {
    const { deps } = network({ 'https://plomberie-dulac.fr/robots.txt': ROBOTS_OPEN, 'https://plomberie-dulac.fr/': { body: HOME } })
    expect(await readSite('plomberie-dulac.fr', null, deps)).toMatchObject({ nameSeen: null, addressSeen: null })
  })

  it('passe en http quand https ne repond pas du tout', async () => {
    const { deps } = network({ 'http://dulac.fr/robots.txt': { status: 404 }, 'http://dulac.fr/': { body: '<p>Bonjour</p>' } })
    expect(await readSite('dulac.fr', null, deps)).toMatchObject({ siteClass: 'construction', siteUrl: 'http://dulac.fr/' })
  })

  it('rien ne repond, ou la garde refuse l adresse : aucun site', async () => {
    expect(await readSite('dulac.fr', null, network({}).deps)).toMatchObject({ siteClass: 'aucun', siteUrl: null })
    const blocked = network({
      'https://interne.fr/robots.txt': new BlockedRequestError('adresse interne', 'address'),
      'http://interne.fr/robots.txt': new BlockedRequestError('adresse interne', 'address'),
    })
    expect(await readSite('interne.fr', null, blocked.deps)).toMatchObject({ siteClass: 'aucun' })
    expect(blocked.asked).toEqual(['https://interne.fr/robots.txt', 'http://interne.fr/robots.txt'])
  })

  it('robots.txt ferme le site, ou ne peut pas etre servi : on ne lit pas l accueil', async () => {
    for (const robots of [{ status: 200, contentType: 'text/plain', body: 'User-agent: *\nDisallow: /' }, { status: 503 }]) {
      const { deps, asked } = network({ 'https://dulac.fr/robots.txt': robots, 'https://dulac.fr/': { body: HOME } })
      expect(await readSite('dulac.fr', null, deps)).toMatchObject({ siteClass: null })
      expect(asked).toEqual(['https://dulac.fr/robots.txt'])
    }
  })

  it('ne lit pas une page que robots.txt ferme', async () => {
    const { deps, asked } = network({
      'https://plomberie-dulac.fr/robots.txt': { status: 200, contentType: 'text/plain', body: 'User-agent: CNXBot\nDisallow: /mentions-legales' },
      'https://plomberie-dulac.fr/': { body: HOME },
      'https://plomberie-dulac.fr/mentions-legales': { body: LEGAL },
      'https://plomberie-dulac.fr/contact': { body: '<p>jean@plomberie-dulac.fr</p>' },
    })
    const reading = await readSite('plomberie-dulac.fr', null, deps)
    expect(asked).not.toContain('https://plomberie-dulac.fr/mentions-legales')
    expect(reading).toMatchObject({ sirensFound: [], email: { email: 'jean@plomberie-dulac.fr' } })
  })

  it('un domaine qui renvoie vers une place de marche est parque, vers un reseau social n a pas de site', async () => {
    const forSale = network({ 'https://dulac.fr/robots.txt': { status: 404 }, 'https://dulac.fr/': { url: 'https://forsale.godaddy.com/dulac.fr' } })
    expect(await readSite('dulac.fr', null, forSale.deps)).toMatchObject({ siteClass: 'parking', siteUrl: 'https://forsale.godaddy.com/dulac.fr' })
    const social = network({ 'https://dulac.fr/robots.txt': { status: 404 }, 'https://dulac.fr/': { url: 'https://www.facebook.com/plomberiedulac' } })
    expect(await readSite('dulac.fr', null, social.deps)).toMatchObject({ siteClass: 'aucun', siteUrl: 'https://www.facebook.com/plomberiedulac' })
  })

  it('une adresse trop longue pour la base se garde sans ses parametres, puis reduite au site', async () => {
    const token = 'x'.repeat(2_100)
    const signIn = network({ 'https://dulac.fr/robots.txt': { status: 404 }, 'https://dulac.fr/': { url: `https://comptes.example/connexion?suite=${token}`, body: '<p>jean@dulac.fr</p>' } })
    expect(await readSite('dulac.fr', null, signIn.deps)).toMatchObject({
      siteUrl: 'https://comptes.example/connexion',
      email: { email: 'jean@dulac.fr', page: 'https://comptes.example/connexion' },
    })
    const endless = network({ 'https://dulac.fr/robots.txt': { status: 404 }, 'https://dulac.fr/': { url: `https://www.facebook.com/${token}` } })
    expect(await readSite('dulac.fr', null, endless.deps)).toMatchObject({ siteClass: 'aucun', siteUrl: 'https://www.facebook.com/' })
  })

  it('une page parquee ne fait lire aucune autre page', async () => {
    const { deps, asked } = network({
      'https://dulac.fr/robots.txt': { status: 404 },
      'https://dulac.fr/': { body: '<title>Parked Domain name on Hostinger DNS system</title><a href="/contact">Contact</a>' },
    })
    expect(await readSite('dulac.fr', null, deps)).toMatchObject({ siteClass: 'parking' })
    expect(asked).toEqual(['https://dulac.fr/robots.txt', 'https://dulac.fr/'])
  })

  it('passe le temps alloue au domaine, ne demande plus rien', async () => {
    const clock = { now: 0 }
    const { deps, asked } = network(
      {
        'https://plomberie-dulac.fr/robots.txt': ROBOTS_OPEN,
        'https://plomberie-dulac.fr/': { body: HOME },
        'https://plomberie-dulac.fr/mentions-legales': { body: LEGAL },
      },
      clock,
    )
    const slowDeps: SiteReaderDeps = {
      ...deps,
      fetch: async (url, options) => {
        const response = await deps.fetch(url, options)
        clock.now += 20_000
        return response
      },
    }
    await readSite('plomberie-dulac.fr', null, slowDeps)
    expect(asked).toEqual(['https://plomberie-dulac.fr/robots.txt', 'https://plomberie-dulac.fr/'])
  })
})

describe('auditSite — la lecture du mini-audit (AUD-1)', () => {
  const SITEMAP = `<?xml version="1.0"?><urlset>${Array.from({ length: 12 }, (_, i) => `<url><loc>https://plomberie-dulac.fr/page-${i}</loc></url>`).join('')}<url><loc>https://ailleurs.fr/x</loc></url></urlset>`
  const AUDITED_HOME = `${HOME}<meta name="description" content="Plombier a Troyes"><h1>Plombier à Troyes</h1>`

  it('mesure l accueil sur la regle du crawler, chronometre sa reponse et compte son plan de site', async () => {
    const clock = { now: 1_000 }
    const { deps } = network(
      {
        'https://plomberie-dulac.fr/robots.txt': ROBOTS_OPEN,
        'https://plomberie-dulac.fr/': { body: AUDITED_HOME },
        'https://plomberie-dulac.fr/sitemap.xml': { contentType: 'application/xml', body: SITEMAP },
      },
      clock,
    )
    const fetch = deps.fetch
    deps.fetch = async (url, options) => {
      if (url === 'https://plomberie-dulac.fr/') clock.now += 640
      return fetch(url, options)
    }
    expect(await auditSite('https://plomberie-dulac.fr/', deps)).toEqual({
      state: 'open',
      announcement: null,
      siteUrl: 'https://plomberie-dulac.fr/',
      https: true,
      responseMs: 640,
      title: 'Plomberie Dulac à Troyes',
      titleSaysMore: true,
      metaDescription: 'Plombier a Troyes',
      wordCount: expect.any(Number),
      internalPages: 5,
      sitemapPages: 12,
      hasViewport: true,
      robotsNoindex: false,
      phoneTappable: null,
    })
  })

  it('ne lit ni l accueil ni le plan de site que robots.txt ferme', async () => {
    const { deps, asked } = network({
      'https://ferme.fr/robots.txt': { status: 200, contentType: 'text/plain', body: 'User-agent: CNXBot\nDisallow: /' },
    })
    expect(await auditSite('https://ferme.fr/', deps)).toBeNull()
    expect(asked).toEqual(['https://ferme.fr/robots.txt'])
  })

  it('sans plan de site, le dit', async () => {
    const { deps } = network({ 'https://dulac.fr/robots.txt': ROBOTS_OPEN, 'https://dulac.fr/': { body: HOME } })
    expect(await auditSite('https://dulac.fr/', deps)).toMatchObject({ sitemapPages: null })
  })

  it('un site en preparation se reconnait, et dit ses propres mots (P10)', async () => {
    const preparing = [
      { body: `<title>Dulac</title><p>Le site arrive très bientôt. ${words(60)}</p>`, seen: { state: 'announced', announcement: 'arrive très bientôt', robotsNoindex: false } },
      { body: `<title>La boutique</title><meta name="robots" content="noindex"><p>${words(180)}</p>`, seen: { state: 'hidden', announcement: null, robotsNoindex: true } },
    ]
    for (const { body, seen } of preparing) {
      const { deps } = network({ 'https://dulac.fr/robots.txt': ROBOTS_OPEN, 'https://dulac.fr/': { body } })
      expect(await auditSite('https://dulac.fr/', deps)).toMatchObject(seen)
    }
    // Rempli, il a ete mis en ligne avec un noindex oublie : c'est le premier constat a lui faire.
    const { deps } = network({ 'https://dulac.fr/robots.txt': ROBOTS_OPEN, 'https://dulac.fr/': { body: `${HOME}<meta name="robots" content="noindex">` } })
    expect(await auditSite('https://dulac.fr/', deps)).toMatchObject({ state: 'open', robotsNoindex: true })
  })

  it('un site qui ne repond pas, ou pas une page, ne s audite pas', async () => {
    const { deps } = network({ 'https://dulac.fr/robots.txt': ROBOTS_OPEN, 'https://dulac.fr/': { status: 500, body: 'erreur' } })
    expect(await auditSite('https://dulac.fr/', deps)).toBeNull()
    const refused = network({ 'https://interne.fr/robots.txt': ROBOTS_OPEN, 'https://interne.fr/': new BlockedRequestError('adresse interne', 'address') })
    expect(await auditSite('https://interne.fr/', refused.deps)).toBeNull()
  })
})

describe('auditShop — ce qu une boutique a en ligne (P9f, B9)', () => {
  const SHOP_HOME = `<title>Couleurs du Lac</title><meta name="viewport" content="width=device-width"><a href="/collections/vernis">Vernis</a><a href="/products/vernis-mat">Vernis mat</a><p>${words(400)}</p>`
  const index = (...parts: string[]) => ({ contentType: 'application/xml', body: `<sitemapindex>${parts.map((part) => `<sitemap><loc>https://couleurs.test/${part}</loc></sitemap>`).join('')}</sitemapindex>` })
  const urls = (...paths: string[]) => ({ contentType: 'application/xml', body: `<urlset>${paths.map((path) => `<url><loc>https://couleurs.test${path}</loc></url>`).join('')}</urlset>` })
  const site = (more: Record<string, Answer>) => network({
    'https://couleurs.test/robots.txt': ROBOTS_OPEN,
    'https://couleurs.test/': { body: SHOP_HOME },
    'https://couleurs.test/sitemap.xml': index('produits.xml', 'pages.xml'),
    'https://couleurs.test/produits.xml': urls('/products/vernis-mat', '/products/pinceau-plat', '/products/rouleau'),
    ...more,
  }).deps

  it('compte ses produits et cherche une page pour celui qu on tape', async () => {
    const without = await auditShop('https://couleurs.test/', 'laque satinée', site({ 'https://couleurs.test/pages.xml': urls('/', '/collections/vernis') }))
    expect(without).toMatchObject({ site: { state: 'open', sitemapPages: 5 }, shelf: { products: 3, page: false } })
    const withPage = await auditShop('https://couleurs.test/', 'laque satinée', site({ 'https://couleurs.test/pages.xml': urls('/', '/collections/laques-satinees') }))
    expect(withPage?.shelf).toEqual({ products: 3, page: true })
  })

  it('un plan de site lu a moitie ne prouve rien', async () => {
    const half = await auditShop('https://couleurs.test/', 'laque satinée', site({ 'https://couleurs.test/pages.xml': { status: 503 } }))
    expect(half).toMatchObject({ site: { sitemapPages: 3 }, shelf: { products: null, page: null } })
  })

  it('un site illisible n a pas d audit', async () => {
    expect(await auditShop('https://couleurs.test/', 'laque satinée', site({ 'https://couleurs.test/': { status: 500 } }))).toBeNull()
  })
})

describe('readSiteWords (P9a)', () => {
  it('lit l accueil et les pages qui disent qui et ou, avec les telephones', async () => {
    const { deps } = network({
      'https://plomberie-dulac.fr/robots.txt': ROBOTS_OPEN,
      'https://plomberie-dulac.fr/': { url: 'https://www.plomberie-dulac.fr/', body: `<meta name="description" content="Dépannage 7j/7">${HOME}` },
      'https://www.plomberie-dulac.fr/robots.txt': ROBOTS_OPEN,
      'https://www.plomberie-dulac.fr/contact': { body: '<p>Atelier à Sainte-Savine, 03 25 00 00 00</p>' },
    })
    const site = await readSiteWords('https://plomberie-dulac.fr/', deps)
    expect(site?.text).toMatch(/^Dépannage 7j\/7\nPlomberie Dulac à Troyes/)
    expect(site?.text).toContain('Sainte-Savine')
    expect(site).toMatchObject({ hosts: ['plomberie-dulac.fr'], phones: ['0325000000'] })
  })

  it('lit aussi quelques produits d une boutique (P9f)', async () => {
    const { deps, asked } = network({
      'https://laques.test/robots.txt': { ...ROBOTS_OPEN, body: 'User-agent: *\nDisallow: /products/cachee' },
      'https://laques.test/': { body: '<title>Laques</title><a href="/products/cachee">A</a><a href="/products/blanche">B</a><p>Bienvenue</p>' },
      'https://laques.test/products/blanche': { body: `<title>Laque satinée blanche</title><p>${words(600)}</p>` },
    })
    const site = await readSiteWords('https://laques.test/', deps)
    expect(site?.text).toContain('Laque satinée blanche')
    expect(site?.text).not.toContain('mot599')
    expect(asked).not.toContain('https://laques.test/products/cachee')
  })

  it('ne lit pas un site ferme aux robots, absent, ou renvoye vers un site ferme', async () => {
    const closed = { status: 200, contentType: 'text/plain', body: 'User-agent: *\nDisallow: /' }
    expect(await readSiteWords('https://ferme.fr/', network({ 'https://ferme.fr/robots.txt': closed, 'https://ferme.fr/': { body: HOME } }).deps)).toBeNull()
    expect(await readSiteWords('https://absent.fr/', network({}).deps)).toBeNull()
    expect(await readSiteWords('pas une adresse', network({}).deps)).toBeNull()
    const moved = network({ 'https://a.fr/robots.txt': ROBOTS_OPEN, 'https://a.fr/': { url: 'https://ferme.fr/', body: HOME }, 'https://ferme.fr/robots.txt': closed })
    expect(await readSiteWords('https://a.fr/', moved.deps)).toBeNull()
  })
})

describe('readHomeWords (P9f)', () => {
  it('l accueil seul, coupe a la longueur demandee, sous le meme robots.txt', async () => {
    const { deps, asked } = network({
      'https://laques.test/robots.txt': ROBOTS_OPEN,
      'https://laques.test/': { body: `<meta name="description" content="Toutes les laques"><title>Laques</title><a href="/contact">Contact</a><p>${words(600)}</p>` },
      'https://ferme.test/robots.txt': { ...ROBOTS_OPEN, body: 'User-agent: *\nDisallow: /' },
      'https://ferme.test/': { body: HOME },
    })
    const text = await readHomeWords('https://laques.test/', 100, deps)
    expect(text).toMatch(/^Toutes les laques\nLaques Contact/)
    expect(text?.length).toBeLessThan(130)
    expect(asked).toEqual(['https://laques.test/robots.txt', 'https://laques.test/'])
    expect(await readHomeWords('https://ferme.test/', 100, deps)).toBeNull()
  })
})
