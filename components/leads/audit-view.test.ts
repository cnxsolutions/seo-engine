import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildReport, type SiteObservation } from '@/src/core/domain/leads/audit'
import { pageSubjects } from '@/src/core/domain/leads/subjects'
import { AuditView, type AuditViewProps } from './AuditView'

const SITE: SiteObservation = {
  siteUrl: 'https://plomberie-du-lac.fr/',
  https: false,
  responseMs: 2_100,
  title: 'Accueil',
  metaDescription: '',
  h1: '',
  wordCount: 80,
  internalPages: 1,
  sitemapPages: null,
  hasViewport: false,
  robotsNoindex: false,
  hasLocalBusiness: false,
  cityOnHome: false,
}

function render(overrides: Partial<AuditViewProps> = {}): string {
  const props: AuditViewProps = {
    companyName: 'PLOMBERIE DU LAC',
    town: 'TROYES',
    domain: 'plomberie-du-lac.fr',
    report: buildReport(SITE, pageSubjects('43.22A', 'TROYES'), '2026-12-20'),
    privacyHref: '/confidentialite',
    unsubscribeHref: `/desinscription/${'B'.repeat(43)}`,
    ...overrides,
  }
  return renderToStaticMarkup(createElement(AuditView, props))
}

describe('AuditView — la page d audit (AUD-3)', () => {
  const html = render()

  it('titre le nom de SON entreprise, trois constats, trois pages, un seul appel', () => {
    expect(html).toContain('<h1 id="audit-title" class="prospect__title">PLOMBERIE DU LAC</h1>')
    expect(html.match(/class="prospect-finding /g)).toHaveLength(3)
    expect(html).toContain('Plombier à Troyes : dépannage rapide et devis gratuit')
    expect(html.match(/href="mailto:/g)).toHaveLength(1)
    expect(html).toContain('Lu par notre robot le 20 décembre 2026')
  })

  it('mene a la confidentialite et a la desinscription, sans image ni script', () => {
    expect(html).toContain('href="/confidentialite"')
    expect(html).toContain(`href="/desinscription/${'B'.repeat(43)}"`)
    expect(html).not.toMatch(/<img|<script|style="/i)
  })

  it('echappe tout ce qui vient de Sirene ou du site (R13)', () => {
    const hostile = render({
      companyName: '<script>alert(1)</script>',
      town: '<a href="https://piege.fr">X</a>',
      domain: '"><img src=x onerror=alert(1)>',
      report: buildReport(SITE, pageSubjects('43.22A', '<a href="https://piege.fr">X</a>'), '2026-12-20'),
    })
    expect(hostile).not.toContain('<script')
    expect(hostile).not.toContain('<a href="https://piege.fr"')
    expect(hostile).not.toMatch(/<img/i)
    expect(hostile).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })
})
