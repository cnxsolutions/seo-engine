import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildReport, type SiteObservation } from '@/src/core/domain/leads/audit'
import { AuditView, type AuditViewProps } from './AuditView'

const SITE: SiteObservation = {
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

describe('AuditView — la page d audit (AUD-3)', () => {
  const html = render()

  it('ouvre sur ce que SON site dit a Google, puis tous les constats, ce qui va bien, un seul appel', () => {
    expect(html).toContain('<h1 id="audit-title" class="prospect__title">plomberie-du-lac.fr</h1>')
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
