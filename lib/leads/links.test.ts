import { describe, expect, it } from 'vitest'
import { isPublicLeadPath } from './gate'
import { isLeadToken, leadsOrigin, newLeadToken, prospectLinks } from './links'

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
