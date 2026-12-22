import { describe, expect, it } from 'vitest'
import { isLeadsHost, isLeadsPrivacyPath, isPublicLeadPath, publicPageCsp } from './gate'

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

describe('publicPageCsp', () => {
  it('ne laisse courir que les scripts du nonce, aucun style ni script en ligne, aucun cadre', () => {
    const csp = publicPageCsp('bm9uY2U=')
    expect(csp).toContain("script-src 'self' 'nonce-bm9uY2U=' 'strict-dynamic'")
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("form-action 'self'")
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*/)
    expect(publicPageCsp('bm9uY2U=', true)).toContain("'unsafe-eval'")
  })
})

describe('isLeadsPrivacyPath', () => {
  it('ouvre la page exacte, rien autour', () => {
    expect(isLeadsPrivacyPath('/confidentialite')).toBe(true)
    expect(isLeadsPrivacyPath('/confidentialite/')).toBe(true)
    expect(isLeadsPrivacyPath('/confidentialite/x')).toBe(false)
    expect(isLeadsPrivacyPath('/confidentialites')).toBe(false)
  })
})
