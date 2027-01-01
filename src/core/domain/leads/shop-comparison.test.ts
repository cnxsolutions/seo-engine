import { describe, expect, it } from 'vitest'
import type { AuditReport, AuditShop, PhoneTest, ShopRival } from './audit'
import { reasonsToWrite } from './reasons'
import { shopBlock, shopGaps, shopHeadline, shopRows, shopSteps, visitsAtStake } from './shop-comparison'

const phone = (speed: number | null, mainContentMs: number | null): PhoneTest => ({ speed, accessibility: 90, quality: 90, seo: 90, mainContentMs })
const RIVAL: ShopRival = {
  rank: 2, name: 'Atelier des Laques', url: 'https://atelier.example/collections/laque-satinee', page: true, products: 400, pages: 900, test: phone(70, 2_000),
}
const SHOP: AuditShop = {
  query: 'laque satinée', rank: null, readOn: '2026-12-19', known: true, ai: 'none', holders: [], shelf: { products: 20, page: false }, rival: RIVAL,
}
const NOINDEX = { id: 'indexable' as const, verdict: 'bad' as const, value: null }

function report(shop: Partial<AuditShop> = {}, more: Partial<AuditReport> = {}): AuditReport {
  return {
    version: 2, siteUrl: 'https://couleurs.example/', readOn: '2026-12-20', seen: null, launch: null, place: null, rival: null, demand: null,
    checks: [{ id: 'pages', verdict: 'ok', value: 27 }], shop: { ...SHOP, ...shop }, test: phone(40, 6_500), ...more,
  }
}
const gaps = (...args: Parameters<typeof report>) => shopGaps(report(...args)).map(({ id }) => id)

describe('shopRows — chiffre contre chiffre', () => {
  it('la place, la page du produit, les produits et l affichage', () => {
    expect(shopRows(report())).toEqual([
      { id: 'place', side: 'behind', own: null, rival: 2 },
      { id: 'page', side: 'behind', own: false },
      { id: 'products', side: 'behind', own: 20, rival: 400 },
      { id: 'display', side: 'behind', own: 6_500, rival: 2_000 },
    ])
  })

  it('ce qui n a pas ete lu n a pas de ligne ; les pages remplacent les produits', () => {
    const rows = shopRows(report({ shelf: { products: null, page: null }, rival: { ...RIVAL, test: null } }))
    expect(rows.map(({ id }) => id)).toEqual(['place', 'pages'])
    expect(shopRows(report({ rival: null }))).toEqual([])
  })

  it('le concurrent classe par son accueil n a pas « une page pour ce produit »', () => {
    expect(shopRows(report({ rival: { ...RIVAL, page: false } })).some(({ id }) => id === 'page')).toBe(false)
  })
})

describe('ce qui vaut un e-mail (A5)', () => {
  it('hors de la premiere page, chaque ecart compte', () => {
    expect(gaps()).toEqual(['place', 'page', 'products', 'display'])
    expect(reasonsToWrite(report())).toBe(4)
  })

  it('devant l autre boutique, ou premiere : rien a lui envier', () => {
    expect(gaps({ rank: 1 })).toEqual([])
    expect(reasonsToWrite(report({ rank: 3, rival: { ...RIVAL, rank: 5 } }))).toBe(0)
  })

  it('parmi les trois premiers, sa place n est pas une raison ; une page qui manque en est une', () => {
    const rival = { ...RIVAL, rank: 1 }
    expect(gaps({ rank: 2, rival })).toEqual(['page', 'products', 'display'])
    expect(gaps({ rank: 7 })).toContain('place')
  })

  it('une petite boutique n est pas reprise pour sa taille : peu de produits ne suffit pas', () => {
    const small = report({ rank: 2, rival: { ...RIVAL, rank: 1, test: null }, shelf: { products: 20, page: true } })
    expect(shopGaps(small).map(({ id }) => id)).toEqual(['products'])
    expect(reasonsToWrite(small)).toBe(0)
  })

  it('sans boutique comparable : pas d ecart, pas d e-mail', () => {
    expect(reasonsToWrite(report({ rival: null }))).toBe(0)
  })

  it('bloquee par « noindex », ou inconnue de Google : une raison a elle seule (B11)', () => {
    const closed = report({ rival: null }, { checks: [NOINDEX] })
    expect(shopBlock(closed)).toBe('closed')
    expect(reasonsToWrite(closed)).toBe(1)
    expect(shopBlock(report({ known: false }))).toBe('unknown')
    expect(reasonsToWrite(report({ known: false, rival: null }))).toBe(1)
  })

  it('une panne n est pas un zero, et une boutique classee est montree quoi que dise son accueil (B6)', () => {
    expect(shopBlock(report({ known: null }))).toBeNull()
    expect(shopBlock(report({ rank: 8 }, { checks: [NOINDEX] }))).toBeNull()
  })
})

describe('les visites a gagner (A7)', () => {
  const demand = { low: 1_000, high: 10_000, readOn: '2026-12-19' }

  it('moins de clics quand Google affiche une reponse de son IA', () => {
    expect(visitsAtStake(report({ ai: 'silent' }, { demand }))).toEqual({ low: 8, high: 360, per: 'month' })
    expect(visitsAtStake(report({ ai: 'none' }, { demand }))).toEqual({ low: 58, high: 2_260, per: 'month' })
  })

  it('par an quand un mois donne moins d une visite, rien quand une annee non plus', () => {
    expect(visitsAtStake(report({ ai: 'unread' }, { demand: { ...demand, low: 100, high: 1_000 } }))).toEqual({ low: 9, high: 432, per: 'year' })
    expect(visitsAtStake(report({ ai: 'unread' }, { demand: { ...demand, low: 0, high: 10 } }))).toBeNull()
  })

  it('ni sans volume, ni pour une boutique deja parmi les trois premieres', () => {
    expect(visitsAtStake(report())).toBeNull()
    expect(visitsAtStake(report({ rank: 3 }, { demand }))).toBeNull()
  })
})

describe('ce qui se dit d abord, et par quoi commencer', () => {
  it('le titre suit sa place, et ce qui la cache passe avant', () => {
    const headline = (...args: Parameters<typeof report>) => shopHeadline(report(...args), report(...args).shop as AuditShop)
    expect([headline(), headline({ rank: 1 }), headline({ rank: 3 }), headline({ rank: 4 })]).toEqual(['others', 'first', 'shown', 'below'])
    expect([headline({}, { checks: [NOINDEX] }), headline({ known: false })]).toEqual(['closed', 'unknown'])
  })

  it('trois gestes au plus : se montrer, puis la page, puis le reste', () => {
    const steps = (...args: Parameters<typeof report>) => shopSteps(report(...args), report(...args).shop as AuditShop)
    expect(steps({}, { checks: [NOINDEX, { id: 'title', verdict: 'warn', value: 5 }] })).toEqual(['open', 'create_page', 'title'])
    expect(steps({ known: false, shelf: { products: 20, page: true } })).toEqual(['declare', 'complete_page', 'speed'])
    expect(steps({ shelf: { products: null, page: null } })).toEqual(['own_page', 'speed'])
    expect(steps({ rank: 1 }, { test: null })).toEqual([])
  })
})
