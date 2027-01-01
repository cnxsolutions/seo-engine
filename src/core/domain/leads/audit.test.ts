import { describe, expect, it } from 'vitest'
import { auditChecks, buildReport, readReport, type AuditFindings, type SiteObservation } from './audit'
import { SHOP_BEHIND, UNLISTED_SHOP } from './audit.fixture'

const GOOD: SiteObservation = {
  state: 'open', announcement: null,
  siteUrl: 'https://plomberie-du-lac.fr/',
  https: true,
  responseMs: 420,
  title: 'Plombier à Troyes — Plomberie du Lac',
  titleSaysMore: true,
  metaDescription: 'Dépannage, installation et entretien de plomberie à Troyes et dans l’agglomération, devis gratuit sous 24 heures.',
  wordCount: 820,
  internalPages: 12,
  sitemapPages: 14,
  hasViewport: true,
  robotsNoindex: false,
  phoneTappable: true,
}

const checkOf = (site: SiteObservation, id: string) => auditChecks(site).find((check) => check.id === id)
const verdictOf = (site: SiteObservation, id: string) => checkOf(site, id)?.verdict

describe('auditChecks — les constats (AUD-1)', () => {
  it('un site soigné n a rien a corriger', () => {
    expect(auditChecks(GOOD).every((check) => check.verdict === 'ok')).toBe(true)
  })

  it('les fautes qui coutent des clients sont a corriger', () => {
    expect(verdictOf({ ...GOOD, robotsNoindex: true }, 'indexable')).toBe('bad')
    expect(verdictOf({ ...GOOD, https: false }, 'https')).toBe('bad')
    expect(verdictOf({ ...GOOD, hasViewport: false }, 'mobile')).toBe('bad')
    expect(verdictOf({ ...GOOD, title: ' ', titleSaysMore: false }, 'title')).toBe('bad')
    expect(verdictOf({ ...GOOD, responseMs: 3_400 }, 'speed')).toBe('bad')
  })

  it('le reste est a ameliorer', () => {
    expect(verdictOf({ ...GOOD, title: 'Accueil', titleSaysMore: false }, 'title')).toBe('warn')
    expect(verdictOf({ ...GOOD, wordCount: 90 }, 'content')).toBe('warn')
    expect(verdictOf({ ...GOOD, internalPages: 1, sitemapPages: null }, 'pages')).toBe('warn')
    expect(verdictOf({ ...GOOD, phoneTappable: false }, 'phone')).toBe('warn')
    expect(verdictOf({ ...GOOD, metaDescription: '' }, 'description')).toBe('warn')
    expect(verdictOf({ ...GOOD, metaDescription: 'Plombier' }, 'description')).toBe('warn')
  })

  it('ne chicane pas : un titre ou une description un peu longs, cinq pages, 200 mots, une seconde et demie', () => {
    const fine: SiteObservation = {
      ...GOOD,
      title: 'x'.repeat(75),
      metaDescription: 'x'.repeat(190),
      internalPages: 4,
      sitemapPages: null,
      wordCount: 200,
      responseMs: 1_600,
    }
    expect(auditChecks(fine).every((check) => check.verdict === 'ok')).toBe(true)
  })

  it('l accueil est une page : jamais « 0 page »', () => {
    expect(checkOf({ ...GOOD, internalPages: 0, sitemapPages: null }, 'pages')).toEqual({ id: 'pages', verdict: 'warn', value: 1 })
  })

  it('compte les pages du plan du site quand l accueil en lie peu', () => {
    expect(checkOf({ ...GOOD, internalPages: 1, sitemapPages: 25 }, 'pages')).toEqual({ id: 'pages', verdict: 'ok', value: 25 })
  })

  it('sans numero affiche, ne dit rien du telephone', () => {
    expect(checkOf({ ...GOOD, phoneTappable: null }, 'phone')).toBeUndefined()
  })

  it('range le pire d abord', () => {
    const checks = auditChecks({ ...GOOD, metaDescription: '', https: false })
    expect(checks.slice(0, 2).map((check) => check.id)).toEqual(['https', 'description'])
  })
})

describe('le rapport', () => {
  const report = buildReport({ ...GOOD, https: false, wordCount: 90, phoneTappable: false, metaDescription: '' }, '2026-12-20')

  it('garde ce que l accueil dit de lui-meme, sans se laisser remplir', () => {
    expect(report.seen).toEqual({ title: 'Plombier à Troyes — Plomberie du Lac', description: '' })
    expect(buildReport({ ...GOOD, title: 'x'.repeat(5_000) }, '2026-12-20').seen?.title).toHaveLength(300)
  })

  it('se relit tel qu il a ete ecrit', () => {
    expect(readReport(JSON.parse(JSON.stringify(report)))).toEqual(report)
  })

  it('relit un rapport d avant P8 : ses constats abandonnes disparaissent, son lien ouvre toujours', () => {
    const old = {
      version: 1,
      siteUrl: 'https://plomberie-du-lac.fr/',
      readOn: '2026-12-20',
      checks: [
        { id: 'local_data', verdict: 'warn', value: null },
        { id: 'sitemap', verdict: 'warn', value: null },
        { id: 'city', verdict: 'warn', value: null },
        { id: 'h1', verdict: 'warn', value: null },
        { id: 'https', verdict: 'ok', value: null },
      ],
      subjects: ['a', 'b', 'c'],
    }
    expect(readReport(old)).toEqual({ version: 1, siteUrl: old.siteUrl, readOn: old.readOn, seen: null, checks: [{ id: 'https', verdict: 'ok', value: null }], launch: null, place: null, rival: null, shop: null, demand: null, test: null })
  })

  it('refuse ce qui n est pas un rapport', () => {
    expect(readReport(null)).toBeNull()
    expect(readReport({ ...report, version: 3 })).toBeNull()
    expect(readReport({ ...report, siteUrl: 'javascript:alert(1)' })).toBeNull()
    expect(readReport({ ...report, checks: [{ id: 'inconnu', verdict: 'ok', value: null }] })).toBeNull()
    expect(readReport({ ...report, checks: [{ id: 'https', verdict: 'ok', value: 'x' }] })).toBeNull()
    expect(readReport({ ...report, seen: { title: 1, description: '' } })).toBeNull()
  })
})

describe('un site en preparation (P10)', () => {
  const WAITING: SiteObservation = { ...GOOD, state: 'announced', announcement: 'bientôt en ligne', title: 'Dulac', metaDescription: '', wordCount: 12, https: false }

  it('garde les mots de sa page, l outil de son metier, et ne lui reproche rien', () => {
    const report = buildReport(WAITING, '2026-12-30', undefined, '43.22A')
    expect(report).toMatchObject({ version: 2, checks: [], launch: { announced: 'bientôt en ligne', noindex: false, words: 12, tool: 'jobs' } })
    expect(readReport(JSON.parse(JSON.stringify(report)))).toEqual(report)
  })

  it('cache a Google, sans rien annoncer', () => {
    const report = buildReport({ ...WAITING, state: 'hidden', announcement: null, robotsNoindex: true }, '2026-12-30')
    expect(report.launch).toEqual({ announced: null, noindex: true, words: 12, tool: 'crm' })
  })

  it('un site ouvert n en a pas ; un rapport abime ne s ouvre pas', () => {
    expect(buildReport(GOOD, '2026-12-30', undefined, '43.22A').launch).toBeNull()
    const report = buildReport(WAITING, '2026-12-30')
    for (const launch of [{}, 'bientôt', { announced: 3, noindex: false, words: 1, tool: null }, { announced: null, noindex: true, words: 1, tool: 'fusee' }]) {
      expect(readReport({ ...report, launch }), JSON.stringify(launch)).toBeNull()
    }
  })
})

describe('la place et le premier concurrent (P9b)', () => {
  const alpha = { name: 'Alpha Plomberie', rating: 4.9, reviews: 130, website: 'https://alpha.test/', rank: 1 }
  const TEST = { speed: 86, accessibility: 100, quality: 96, seo: null, mainContentMs: 2_400 }
  const FINDINGS: AuditFindings = {
    place: {
      query: 'plombier Troyes', outcome: 'ranked', rank: 4, resultsRead: 57, readOn: '2026-12-30',
      own: { name: 'Plomberie du Lac', rating: 4.2, reviews: 9, website: null },
      leaders: [alpha, { name: 'Marie Exemple, plombier', rating: 5, reviews: 12, website: 'https://marie-exemple.test/', rank: 2 }],
      competitor: alpha,
    },
    shop: null,
    demand: { low: 100, high: 1_000, readOn: '2026-12-30' },
    rivalPages: 55,
    rivalTest: { ...TEST, speed: 72 },
    test: TEST,
  }
  const report = buildReport(GOOD, '2026-12-31', FINDINGS)
  const stored = () => JSON.parse(JSON.stringify(report))

  it('garde les chiffres lus, et se relit tel quel', () => {
    expect(report.rival).toEqual({ ...alpha, pages: 55, test: { ...TEST, speed: 72 } })
    expect(report.place).toMatchObject({ rank: 4, own: { rating: 4.2, reviews: 9 } })
    expect(readReport(stored())).toEqual(report)
  })

  it('un rapport d avant P9d s ouvre encore, sans nombre de recherches', () => {
    const { demand, ...before } = stored()
    expect(demand).toEqual(FINDINGS.demand)
    expect(readReport(before)).toEqual({ ...report, demand: null })
  })

  it('n ecrit ni le nom ni le site d une personne (A8)', () => {
    expect(report.place?.leaders[1]).toEqual({ rank: 2, name: null, website: null, rating: 5, reviews: 12 })
    expect(JSON.stringify(report)).not.toMatch(/marie/i)
  })

  it('refuse une place, un concurrent ou un test abimes', () => {
    const broken = [
      { place: undefined },
      { place: { ...stored().place, outcome: 'premier' } },
      { place: { ...stored().place, rank: null } },
      { place: { ...stored().place, leaders: [{ ...alpha, website: 'javascript:alert(1)' }] } },
      { rival: { ...stored().rival, reviews: 'beaucoup' } },
      { rival: { ...stored().rival, test: 'rapide' } },
      { test: { ...TEST, speed: 'x' } },
      { demand: { low: 1_000, high: 100, readOn: '2026-12-30' } },
      { demand: { low: 100, high: null, readOn: '2026-12-30' } },
      { demand: { low: 100, high: 1_000, readOn: 'hier' } },
    ]
    for (const part of broken) expect(readReport({ ...stored(), ...part })).toBeNull()
  })
})

describe('une boutique en ligne (P9f)', () => {
  const report = buildReport(GOOD, '2026-12-20', SHOP_BEHIND)
  const stored = () => JSON.parse(JSON.stringify(report))

  it('garde sa place, qui tient la page et la boutique comparee, et se relit tel quel', () => {
    expect(report).toMatchObject({ version: 2, place: null, rival: null, demand: SHOP_BEHIND.demand })
    expect(report.shop).toMatchObject({
      query: 'laque satinée', rank: null, known: true, ai: 'cites', shelf: { products: 21, page: false },
      rival: { rank: 2, name: 'Atelier des Laques', page: true, products: 4_465, pages: 4_907, test: { mainContentMs: 5_300 } },
    })
    expect(readReport(stored())).toEqual(report)
  })

  it('un rapport d avant F2 s ouvre encore', () => {
    const before = stored()
    delete before.shop
    expect(readReport(before)).toEqual({ ...report, shop: null })
  })

  it('n ecrit ni le nom ni l adresse d une personne (A8), et garde celui d une enseigne', () => {
    expect(report.shop?.holders[2]).toEqual({ rank: 3, host: null, url: null, kind: 'specialist' })
    const person = { rank: 1, host: 'marie-exemple.test', url: 'https://marie-exemple.test/laque-satinee', title: '', products: 12 }
    const personal = buildReport(GOOD, '2026-12-20', { ...SHOP_BEHIND, shop: { ...UNLISTED_SHOP, rival: person, holders: [{ rank: 4, host: 'yves-rocher.fr', url: 'https://www.yves-rocher.fr/', kind: 'big' }] } })
    expect(JSON.stringify(personal)).not.toMatch(/marie/i)
    expect(personal.shop?.rival).toMatchObject({ name: null, url: null, page: true, products: 12 })
    expect(personal.shop?.holders[0].host).toBe('yves-rocher.fr')
  })

  it('refuse une partie abimee', () => {
    const { shop } = stored()
    const broken = [
      { ...shop, rank: 0 }, { ...shop, query: null }, { ...shop, known: 'oui' }, { ...shop, ai: 'peut-etre' }, { ...shop, readOn: 'hier' },
      { ...shop, shelf: { products: -1, page: null } }, { ...shop, shelf: null }, { ...shop, holders: [{ ...shop.holders[0], url: 'javascript:alert(1)' }] },
      { ...shop, holders: [{ ...shop.holders[0], kind: 'ami' }] }, { ...shop, rival: { ...shop.rival, url: 'javascript:alert(1)' } },
      { ...shop, rival: { ...shop.rival, page: null } }, { ...shop, rival: { ...shop.rival, products: 'beaucoup' } }, 'une boutique',
    ]
    for (const part of broken) expect(readReport({ ...stored(), shop: part })).toBeNull()
  })
})
