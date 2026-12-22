import { describe, expect, it } from 'vitest'
import { auditChecks, buildReport, countByVerdict, headlineChecks, readReport, type SiteObservation } from './audit'

const GOOD: SiteObservation = {
  siteUrl: 'https://plomberie-du-lac.fr/',
  https: true,
  responseMs: 420,
  title: 'Plombier à Troyes — Plomberie du Lac',
  metaDescription: 'Dépannage, installation et entretien de plomberie à Troyes et dans l’agglomération, devis gratuit sous 24 heures.',
  h1: 'Plombier à Troyes',
  wordCount: 820,
  internalPages: 12,
  sitemapPages: 14,
  hasViewport: true,
  robotsNoindex: false,
  hasLocalBusiness: true,
  cityOnHome: true,
}

const verdictOf = (site: SiteObservation, id: string) => auditChecks(site).find((check) => check.id === id)?.verdict

describe('auditChecks — les constats (AUD-1)', () => {
  it('un site soigné n a rien a corriger', () => {
    expect(auditChecks(GOOD).every((check) => check.verdict === 'ok')).toBe(true)
  })

  it('les fautes qui coutent des clients sont a corriger', () => {
    expect(verdictOf({ ...GOOD, https: false }, 'https')).toBe('bad')
    expect(verdictOf({ ...GOOD, hasViewport: false }, 'mobile')).toBe('bad')
    expect(verdictOf({ ...GOOD, robotsNoindex: true }, 'indexable')).toBe('bad')
    expect(verdictOf({ ...GOOD, title: '' }, 'title')).toBe('bad')
    expect(verdictOf({ ...GOOD, wordCount: 60 }, 'content')).toBe('bad')
    expect(verdictOf({ ...GOOD, internalPages: 1, sitemapPages: null }, 'pages')).toBe('bad')
    expect(verdictOf({ ...GOOD, responseMs: 3_400 }, 'speed')).toBe('bad')
  })

  it('le reste est a ameliorer', () => {
    expect(verdictOf({ ...GOOD, title: 'Accueil' }, 'title')).toBe('warn')
    expect(verdictOf({ ...GOOD, metaDescription: '' }, 'description')).toBe('warn')
    expect(verdictOf({ ...GOOD, h1: ' ' }, 'h1')).toBe('warn')
    expect(verdictOf({ ...GOOD, wordCount: 250 }, 'content')).toBe('warn')
    expect(verdictOf({ ...GOOD, internalPages: 4, sitemapPages: 5 }, 'pages')).toBe('warn')
    expect(verdictOf({ ...GOOD, sitemapPages: null }, 'sitemap')).toBe('warn')
    expect(verdictOf({ ...GOOD, cityOnHome: false }, 'city')).toBe('warn')
    expect(verdictOf({ ...GOOD, hasLocalBusiness: false }, 'local_data')).toBe('warn')
    expect(verdictOf({ ...GOOD, responseMs: 2_000 }, 'speed')).toBe('warn')
  })

  it('sans ville connue, pas de constat sur la ville', () => {
    expect(verdictOf({ ...GOOD, cityOnHome: null }, 'city')).toBeUndefined()
  })

  it('compte les pages du plan du site quand l accueil en lie peu', () => {
    expect(auditChecks({ ...GOOD, internalPages: 2, sitemapPages: 25 }).find((check) => check.id === 'pages')).toEqual({ id: 'pages', verdict: 'ok', value: 25 })
  })

  it('range le pire d abord', () => {
    const checks = auditChecks({ ...GOOD, h1: '', https: false })
    expect(checks.slice(0, 2).map((check) => check.id)).toEqual(['https', 'h1'])
  })
})

describe('le rapport', () => {
  const report = buildReport({ ...GOOD, https: false, h1: '', hasLocalBusiness: false, wordCount: 200 }, ['a', 'b', 'c'], '2026-12-20')

  it('nomme d abord les pires constats', () => {
    expect(headlineChecks(report).map((check) => check.id)).toEqual(['https', 'h1', 'content'])
    expect(countByVerdict(report)).toMatchObject({ bad: 1, warn: 3 })
  })

  it('se relit tel qu il a ete ecrit', () => {
    expect(readReport(JSON.parse(JSON.stringify(report)))).toEqual(report)
  })

  it('refuse ce qui n est pas un rapport', () => {
    expect(readReport(null)).toBeNull()
    expect(readReport({ ...report, version: 2 })).toBeNull()
    expect(readReport({ ...report, siteUrl: 'javascript:alert(1)' })).toBeNull()
    expect(readReport({ ...report, checks: [{ id: 'inconnu', verdict: 'ok', value: null }] })).toBeNull()
    expect(readReport({ ...report, checks: [{ id: 'https', verdict: 'ok', value: 'x' }] })).toBeNull()
    expect(readReport({ ...report, subjects: [1] })).toBeNull()
  })
})
