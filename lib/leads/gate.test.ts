import { describe, expect, it } from 'vitest'
import { isLeadsHost, isPublicLeadPath } from './gate'

describe('isLeadsHost', () => {
  it('reconnait l adresse de la prospection, port compris, en local aussi', () => {
    for (const host of ['leads.cnx-solutions.fr', 'LEADS.cnx-solutions.fr', 'leads.cnx-solutions.fr:443', 'leads.localhost:3000']) {
      expect(isLeadsHost(host), host).toBe(true)
    }
  })

  it('ne confond pas un nom qui contient seulement le mot', () => {
    for (const host of [null, '', 'leads', 'seo.cnx-solutions.fr', 'leadsx.cnx-solutions.fr', 'xleads.cnx-solutions.fr', 'seo.leads.fr', 'localhost:3000']) {
      expect(isLeadsHost(host), String(host)).toBe(false)
    }
  })
})

describe('isPublicLeadPath', () => {
  it('ouvre un seul segment de jeton, barre finale toleree', () => {
    expect(isPublicLeadPath('/a/k3Jx9QwZr7Vb2Lm8Np4Ts1')).toBe(true)
    expect(isPublicLeadPath('/desinscription/k3Jx9QwZr7Vb2Lm8Np4Ts1/')).toBe(true)
  })

  it('refuse un jeton trop court, trop long ou hors alphabet', () => {
    expect(isPublicLeadPath('/a/k3Jx9QwZr7Vb2Lm8Np4T')).toBe(false)
    expect(isPublicLeadPath(`/a/${'a'.repeat(65)}`)).toBe(false)
    expect(isPublicLeadPath('/a/k3Jx9QwZr7Vb2Lm8Np4Ts1%2F..')).toBe(false)
    expect(isPublicLeadPath('/a/k3Jx9QwZr7Vb2Lm8Np4Ts1.')).toBe(false)
  })
})
