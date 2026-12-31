import { describe, expect, it } from 'vitest'
import { isPublicLeadPath } from './gate'
import { isLeadToken, leadsOrigin, newLeadToken, previewHtml, prospectLinks } from './links'

describe('leadsOrigin — l adresse de la prospection, tiree de celle du moteur', () => {
  it('remplace le premier nom, ou le met devant', () => {
    expect(leadsOrigin('https://seo.cnx-solutions.fr')).toBe('https://leads.cnx-solutions.fr')
    expect(leadsOrigin('https://seo.cnx-solutions.fr/')).toBe('https://leads.cnx-solutions.fr')
    expect(leadsOrigin('https://cnx-solutions.fr')).toBe('https://leads.cnx-solutions.fr')
    expect(leadsOrigin('http://localhost:3000')).toBe('http://leads.localhost:3000')
  })
})

describe('les jetons', () => {
  it('256 bits tires au hasard, dans l alphabet que la porte accepte', () => {
    const tokens = new Set(Array.from({ length: 50 }, newLeadToken))
    expect(tokens.size).toBe(50)
    for (const token of tokens) {
      expect(isLeadToken(token)).toBe(true)
      expect(isPublicLeadPath(`/a/${token}`)).toBe(true)
    }
  })

  it('des liens qui menent aux pages publiques, et rien pour un jeton invalide', () => {
    const links = prospectLinks('https://leads.cnx-solutions.fr', { token: 'A'.repeat(43), unsubscribeToken: 'B'.repeat(43) })
    expect(links).toEqual({
      audit: `https://leads.cnx-solutions.fr/a/${'A'.repeat(43)}`,
      unsubscribePage: `https://leads.cnx-solutions.fr/desinscription/${'B'.repeat(43)}`,
      unsubscribeOneClick: `https://leads.cnx-solutions.fr/api/leads/desinscription/${'B'.repeat(43)}`,
      privacy: 'https://leads.cnx-solutions.fr/confidentialite',
    })
    expect(() => prospectLinks('https://leads.cnx-solutions.fr', { token: '../x', unsubscribeToken: 'B'.repeat(43) })).toThrow(/jeton/)
  })
})

describe('previewHtml — l e-mail tel que l ecran de l operateur le montre', () => {
  const links = prospectLinks('https://leads.cnx-solutions.fr', { token: 'A'.repeat(43), unsubscribeToken: 'B'.repeat(43) })
  const link = (href: string) => `<a href="${href}" style="color:#687080;">Lien</a>`

  it('ouvre l audit a part, sans le compter comme ouvert par le prospect', () => {
    expect(previewHtml(link(links.audit))).toBe(`<a href="${links.audit}?apercu=1" target="_blank" rel="noopener noreferrer" style="color:#687080;">Lien</a>`)
  })

  it('ouvre a part tout autre lien, tel quel', () => {
    for (const href of [links.privacy, 'https://www.google.com/maps/search/plombier%20Troyes?hl=fr&amp;x=1']) {
      expect(previewHtml(link(href))).toContain(`<a href="${href}" target="_blank"`)
    }
  })

  it('n ouvre ni la desinscription du prospect, ni un appel', () => {
    for (const href of [links.unsubscribePage, 'tel:+33123456789']) {
      expect(previewHtml(link(href))).toBe('<a style="color:#687080;">Lien</a>')
    }
  })
})
