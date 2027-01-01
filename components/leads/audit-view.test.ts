import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildReport, type AuditFindings, type ReadShop, type SiteObservation } from '@/src/core/domain/leads/audit'
import { BEHIND, SHOP_BEHIND, UNLISTED_SHOP } from '@/src/core/domain/leads/audit.fixture'
import { AuditView, type AuditViewProps } from './AuditView'

const SITE: SiteObservation = {
  state: 'open', announcement: null,
  siteUrl: 'https://plomberie-du-lac.fr/',
  https: false,
  responseMs: 2_100,
  title: 'Plomberie du Lac',
  titleSaysMore: false,
  metaDescription: '',
  wordCount: 80,
  internalPages: 1,
  sitemapPages: null,
  hasViewport: false,
  robotsNoindex: false,
  phoneTappable: null,
}

function render(overrides: Partial<AuditViewProps> = {}): string {
  const props: AuditViewProps = {
    domain: 'plomberie-du-lac.fr',
    report: buildReport(SITE, '2026-12-20'),
    privacyHref: '/confidentialite',
    unsubscribeHref: `/desinscription/${'B'.repeat(43)}`,
    ...overrides,
  }
  return renderToStaticMarkup(createElement(AuditView, props))
}

describe('AuditView — un site en préparation (P10)', () => {
  const WAITING: SiteObservation = { ...SITE, state: 'announced', announcement: 'bientôt en ligne', wordCount: 12 }
  const page = (site: Partial<SiteObservation> = {}, findings?: AuditFindings, activity: string | null = '43.22A') =>
    render({ report: buildReport({ ...WAITING, ...site }, '2026-12-30', findings, activity) })

  it('cite sa page, ne lui reproche rien, et dit quoi préparer', () => {
    const html = page()
    expect(html).toContain('Votre site arrive. Soyez trouvé dès le premier jour.')
    expect(html).toContain('Le 30 décembre 2026, plomberie-du-lac.fr disait «\u00a0bientôt en ligne\u00a0».')
    expect(html).toContain('Votre page d’accueil comptait 12 mots')
    for (const absent of ['Ce que nous corrigerions', 'prospect-finding', 'prospect-tone--bad', 'prospect-score']) expect(html).not.toContain(absent)
    for (const step of ['Votre fiche Google.', 'Une page par service.', 'Vos premiers avis.']) expect(html).toContain(`<strong>${step}</strong>`)
    expect(html).toContain('Un logiciel pour vos devis et vos chantiers')
    expect(html).toContain('On prépare votre ouverture ?')
    expect(html.match(/href="mailto:/g)).toHaveLength(1)
    expect(html).toContain('href="/confidentialite"')
  })

  it('sans recherche locale, montre l’étude et sa source ; avec un concurrent, le montre lui', () => {
    const study = page()
    expect(study).toContain('<strong>73 %</strong>')
    expect(study).toContain('href="https://ahrefs.com/blog/how-long-does-it-take-to-rank/"')
    const placed = page({}, BEHIND)
    expect(placed).toContain('id="audit-leaders"')
    expect(placed).toContain('id="audit-customers"')
    expect(placed).not.toContain('73 %')
  })

  it('caché à Google : le dit, ajoute l’étape, et ne montre pas un résultat qui n’existe pas', () => {
    const html = page({ state: 'hidden', announcement: null, robotsNoindex: true, wordCount: 180 })
    expect(html).toContain('Votre site est encore caché à Google.')
    expect(html).toContain('<strong>Laisser Google entrer.</strong>')
    expect(html).not.toContain('prospect-preview')
    expect(html).not.toContain('comptait')
  })

  it('un éditeur de logiciels ne se voit pas proposer de logiciel', () => {
    expect(page({}, undefined, '62.01Z')).not.toContain('id="audit-tool"')
  })
})

describe('AuditView — la page d audit (AUD-3)', () => {
  const html = render()

  it('ouvre sur ce que SON site dit a Google, puis tous les constats, ce qui va bien, un seul appel', () => {
    expect(html).toMatch(/<h1 id="audit-title" class="prospect__title"><a href="https:\/\/plomberie-du-lac.fr\/" target="_blank" rel="noopener noreferrer nofollow">plomberie-du-lac.fr /)
    expect(html).toContain('<p class="prospect-preview__title">Plomberie du Lac</p>')
    expect(html).toContain('Aucun texte de présentation.')
    // https, mobile, titre, texte, pages, description.
    expect(html.match(/class="prospect-finding /g)).toHaveLength(6)
    expect(html).toContain('<li>Google a le droit d’afficher votre site</li>')
    expect(html.match(/href="mailto:/g)).toHaveLength(1)
    expect(html).toContain('telle qu’elle était le 20 décembre 2026')
  })

  it('coupe un titre trop long la ou Google le coupe, sur un mot', () => {
    const long = render({ report: buildReport({ ...SITE, title: 'Plombier à Troyes, dépannage rapide et installation de chaudières dans toute l’Aube' }, '2026-12-20') })
    expect(long).toContain('<p class="prospect-preview__title">Plombier à Troyes, dépannage rapide et installation de…</p>')
  })

  it('un site sans rien a corriger ne s annonce pas « a corriger »', () => {
    const fine: SiteObservation = {
      ...SITE, https: true, hasViewport: true, titleSaysMore: true, wordCount: 500, internalPages: 6,
      metaDescription: 'Dépannage, installation et entretien de plomberie à Troyes, devis gratuit sous 24 heures.',
    }
    const clean = render({ report: buildReport(fine, '2026-12-20') })
    expect(clean).toContain('Notre avis')
    expect(clean).not.toContain('Ce que nous corrigerions')
    expect(clean).not.toContain('prospect-finding ')
  })

  it('un site bien construit mais lent a s afficher a quelque chose a corriger', () => {
    const fine: SiteObservation = {
      ...SITE, responseMs: 740, https: true, hasViewport: true, titleSaysMore: true, wordCount: 500, internalPages: 6,
      metaDescription: 'Dépannage, installation et entretien de plomberie à Troyes, devis gratuit sous 24 heures.',
    }
    const slow = render({
      report: buildReport(fine, '2026-12-20', { place: null, shop: null, demand: null, rivalPages: null, rivalTest: null, test: { speed: 76, accessibility: 100, quality: 96, seo: 100, mainContentMs: 7_100 } }),
    }).replace(/[\u00a0\u202f]/g, ' ')
    expect(slow).not.toContain('Rien à corriger')
    expect(slow).toContain('Ce que nous corrigerions')
    expect(slow).toContain('prospect-finding--bad')
    expect(slow).toContain('Votre page met 7,1 s à s’afficher sur téléphone')
    expect(slow).not.toContain('Votre site répond vite')
  })

  it('un rapport d avant P8, sans citation, s affiche encore', () => {
    const old = render({ report: { ...buildReport(SITE, '2026-12-20'), seen: null } })
    expect(old).not.toContain('prospect-preview')
    expect(old).toContain('plomberie-du-lac.fr')
  })

  it('ne dit rien de la facon dont CNX prospecte', () => {
    expect(html).not.toMatch(/sirene|insee|afnic|registre|robot|démarrent/i)
  })

  it('mene a la confidentialite et a la desinscription, sans image ni script', () => {
    expect(html).toContain('href="/confidentialite"')
    expect(html).toContain(`href="/desinscription/${'B'.repeat(43)}"`)
    expect(html).not.toMatch(/<img|<script|style="/i)
  })

  it('echappe tout ce qui vient du site (R13)', () => {
    const hostile = render({
      domain: '"><img src=x onerror=alert(1)>',
      report: buildReport({ ...SITE, title: '<script>alert(1)</script>', metaDescription: '<a href="https://piege.fr">X</a>' }, '2026-12-20'),
    })
    expect(hostile).not.toContain('<script')
    expect(hostile).not.toContain('<a href="https://piege.fr"')
    expect(hostile).not.toMatch(/<img/i)
    expect(hostile).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })
})

describe('AuditView — face au premier concurrent (P9b)', () => {
  const FINE: SiteObservation = {
    ...SITE, https: true, hasViewport: true, titleSaysMore: true, wordCount: 500, internalPages: 4,
    metaDescription: 'Dépannage, installation et entretien de plomberie à Troyes, devis gratuit sous 24 heures.',
  }
  const alpha = { name: 'Alpha Plomberie - Dépannage à Troyes', rating: 5, reviews: 130, website: 'https://alpha.test/', rank: 1 }
  const TEST = { speed: 45, accessibility: 100, quality: 96, seo: null, mainContentMs: 6_300 }
  const FOUND: AuditFindings = {
    place: {
      query: 'plombier Troyes', outcome: 'absent', rank: null, resultsRead: 57, readOn: '2026-12-30', own: null, competitor: alpha,
      leaders: [alpha, { name: 'Marie Exemple', rating: 4.9, reviews: 38, website: 'https://marie-exemple.test/', rank: 2 }],
    },
    shop: null,
    demand: { low: 100, high: 1_000, readOn: '2026-12-29' },
    rivalPages: 55, rivalTest: { ...TEST, mainContentMs: 2_100 }, test: TEST,
  }
  const page = (findings: Partial<AuditFindings> = {}, site = FINE) => render({ report: buildReport(site, '2026-12-31', { ...FOUND, ...findings }) })
  const html = page()

  it('dit sa place, qui est premier, ce qu il a de plus et par quoi commencer', () => {
    expect(html).toContain('Vos clients ne vous trouvent pas sur Google Maps.')
    expect(html).toContain('<strong>Absent</strong>')
    expect(html).toContain('Vous face à Alpha Plomberie')
    expect(html).toContain('130 avis · 5,0')
    expect(html).toContain('Son site a 55 pages, le vôtre 5.')
    expect(html).toContain('Créer votre fiche Google.')
  })

  it('tout se verifie d un clic : son site, le concurrent, la recherche, le test', () => {
    for (const href of [
      'https://plomberie-du-lac.fr/', 'https://alpha.test/', 'https://www.google.com/maps/search/plombier%20Troyes?hl=fr',
      'https://firstpagesage.com/reports/google-click-through-rates-ctrs-by-ranking-position/',
      'https://pagespeed.web.dev/analysis?url=https%3A%2F%2Fplomberie-du-lac.fr%2F&amp;form_factor=mobile&amp;hl=fr',
    ]) expect(html).toContain(`href="${href}"`)
  })

  it('dit combien de clients, avec de quoi refaire le calcul (A7)', () => {
    const plain = html.replace(/[\u00a0\u202f]/g, ' ')
    expect(plain).toContain('Avec une des trois premières places pour « plombier Troyes », par mois<strong>1 à 15 clients</strong>')
    for (const term of ['100 à 1 000', '12 à 15 %', '1 sur 10']) expect(plain).toContain(`<dd>${term}</dd>`)
    expect(plain).toContain('Une estimation, pas une promesse.')
    expect(plain).toContain('Google donne les recherches par tranche')
    expect(plain).toContain('Recherches relevées le 29 décembre 2026 dans Google Ads.')
  })

  it('un chiffre exact n est pas dit « par tranche », et un petit volume se compte par an', () => {
    const exact = page({ demand: { low: 40, high: 40, readOn: '2026-12-29' } })
    expect(exact).toContain(', par an<strong>5 à 7 clients</strong>')
    expect(exact).toContain('<dd>40</dd>')
    expect(exact).toContain('<dd>12</dd>')
    expect(exact).not.toContain('par tranche')
  })

  it('sans volume, ou deja parmi les trois premiers : aucun nombre de clients (A7)', () => {
    const shown = { ...FOUND.place!, outcome: 'ranked' as const, rank: 3, own: { name: 'x', rating: 5, reviews: 9, website: null } }
    for (const other of [page({ demand: null }), page({ place: shown }), page({ place: null })]) expect(other).not.toMatch(/clients peuvent vous appeler|\d clients?</)
  })

  it('ne nomme pas une personne, ni ne mene a son site (A8)', () => {
    expect(html).toContain('Un confrère')
    expect(html).not.toMatch(/marie/i)
  })

  it('un nombre d avis inconnu ne devient pas « aucun », et rien n est en rouge', () => {
    const unsure = page({ place: { ...FOUND.place!, outcome: 'unsure' }, rivalPages: null, rivalTest: null })
    expect(unsure).toContain('avis non affichés')
    expect(unsure).not.toContain('aucun avis')
    expect(unsure).not.toContain('prospect-tone--bad')
    expect(unsure).not.toContain('prospect-leader--bad')
    expect(unsure).not.toContain('Pourquoi on l’appelle avant vous')
  })

  it('le premier n est pas mis en rouge a cote des autres', () => {
    const first = page({ place: { ...FOUND.place!, outcome: 'ranked', rank: 1, own: { name: 'x', rating: 5, reviews: 200, website: null }, leaders: [{ ...alpha, rank: 2 }], competitor: { ...alpha, rank: 2 } } })
    expect(first).toContain('Vous êtes le premier sur Google Maps.')
    expect(first).toContain('Qui vient derrière vous')
    expect(first).toContain('prospect-leader--you prospect-leader--good')
  })

  it('le test de Google et le notre ne se contredisent pas', () => {
    expect(html).toContain('aria-label="Vitesse : 45 sur 100"')
    expect(html).toContain('aria-label="Bases pour Google : pas de note"')
    expect(html).not.toContain('Votre site répond vite')
    expect(page({ test: null })).toContain('Votre site répond vite')
    expect(page({ test: null })).not.toContain('testé par Google')
  })

  it('sans style en ligne, sans image, sans script, et sans dire comment CNX prospecte', () => {
    expect(html).not.toMatch(/<img|<script|style="/i)
    expect(html).not.toMatch(/sirene|insee|afnic|registre|robot/i)
  })

  it('echappe le nom d un concurrent (R13)', () => {
    const hostile = page({ place: { ...FOUND.place!, competitor: { ...alpha, name: '<img src=x onerror=alert(1)>' }, leaders: [{ ...alpha, name: '"><script>alert(1)</script>' }] } })
    expect(hostile).not.toMatch(/<img|<script/i)
    expect(hostile).toContain('&lt;img src=x')
  })
})

describe('AuditView — une boutique en ligne (P9f, F2)', () => {
  const SHOP_SITE: SiteObservation = {
    ...SITE, siteUrl: 'https://couleurs-du-lac.example/', https: true, hasViewport: true, title: 'Couleurs du Lac', wordCount: 500, sitemapPages: 27,
    metaDescription: 'Peintures, vernis et laques en ligne, livrés chez vous en 48 heures, conseils par téléphone.',
  }
  const page = (shop: Partial<ReadShop> = {}, findings: Partial<AuditFindings> = {}, site: Partial<SiteObservation> = {}) =>
    render({ domain: 'couleurs-du-lac.example', report: buildReport({ ...SHOP_SITE, ...site }, '2026-12-31', { ...SHOP_BEHIND, shop: { ...UNLISTED_SHOP, ...shop }, ...findings }) }).replace(/[\u00a0\u202f]/g, ' ')
  const html = page()

  it('dit sa place sur Google, qui est vu d abord, ce qu il a de plus et par quoi commencer', () => {
    expect(html).toContain('Vos clients trouvent d’autres boutiques avant la vôtre.')
    expect(html).toContain('<strong>Pas en première page</strong>')
    expect(html).toContain('Qui vos clients voient d’abord')
    expect(html).toContain('Vous face à Atelier des Laques')
    for (const reason of ['On le voit avant vous.', 'Il a une page pour ce produit.', 'Il a 4 465 fiches de produits en ligne, vous 21.', 'Son site s’affiche plus vite : 5,3 s contre 6,5 s.', 'Google le cite dans sa réponse.']) expect(html).toContain(`<strong>${reason}</strong>`)
    expect(html).toContain('<strong>Créer une page « laque satinée ».</strong>')
    expect(html).not.toMatch(/Google Maps|avis|<strong>Absent/)
  })

  it('tout se verifie d un clic : la recherche, la page de l autre, l etude des clics', () => {
    expect(html).toContain('href="https://www.google.fr/search?q=laque+satin%C3%A9e&amp;hl=fr&amp;gl=fr"')
    expect(html).toContain('href="https://atelier-des-laques.example/collections/laque-satinee"')
    expect(html).toContain('href="https://www.leroymerlin.fr/laque-satinee/"')
  })

  it('le calcul des visites est a cote du chiffre (A7), et absent sans volume', () => {
    expect(html).toContain('<strong>8 à 360 visites</strong>')
    expect(html).toContain('<dd>1 000 à 10 000</dd>')
    expect(html).toContain('<dd>0,8 à 3,6 %</dd>')
    expect(html).toContain('le calcul en tient compte')
    expect(page({}, { demand: null })).not.toContain('id="audit-customers"')
    expect(page({ rank: 2 })).not.toContain('id="audit-customers"')
  })

  it('seule, cachee ou inconnue de Google : le dit, sans tableau', () => {
    const closed = page({ rival: null }, {}, { robotsNoindex: true })
    expect(closed).toContain('Votre boutique demande à Google de ne pas l’afficher.')
    expect(closed).toContain('<strong>Laisser Google afficher votre boutique.</strong>')
    expect(closed).not.toContain('id="audit-versus"')
    expect(page({ known: false, rival: null, holders: [] })).toContain('Google ne montre encore aucune page de votre boutique.')
  })

  it('premiere : sa place d abord, et les autres derriere', () => {
    const first = page({ rank: 1, holders: UNLISTED_SHOP.holders.map((holder) => ({ ...holder, rank: holder.rank + 1 })) })
    expect(first).toContain('Vous êtes premier sur Google.')
    expect(first).toContain('Qui vient derrière vous')
    expect(first.indexOf('prospect-leader--you')).toBeLessThan(first.indexOf('leroymerlin.fr'))
  })

  it('ne nomme pas une personne, ni ne mene a son site (A8)', () => {
    expect(html).not.toMatch(/marie/i)
    expect(html).toContain('<span class="prospect-leader__name">Une autre boutique</span>')
  })

  it('sans style en ligne, sans image, sans script, et echappe ce qu on a lu ailleurs (R13)', () => {
    expect(html).not.toMatch(/<img|<script|style="/i)
    expect(html).not.toMatch(/sirene|insee|afnic|registre|robot/i)
    const hostile = page({ query: '"><script>alert(1)</script>' })
    expect(hostile).not.toMatch(/<script/i)
    expect(hostile).toContain('&lt;script&gt;')
  })
})
