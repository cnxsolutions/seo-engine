import { describe, expect, it } from 'vitest'
import { buildReport, type SiteObservation } from '@/src/core/domain/leads/audit'
import { pageSubjects } from '@/src/core/domain/leads/subjects'
import { renderProspectEmail, renderReminderEmail, type ProspectEmailInput } from './email'
import { prospectLinks } from './links'

const SITE: SiteObservation = {
  siteUrl: 'https://plomberie-du-lac.fr/',
  https: false,
  responseMs: 900,
  title: 'Accueil',
  metaDescription: '',
  h1: 'Plombier',
  wordCount: 180,
  internalPages: 2,
  sitemapPages: null,
  hasViewport: true,
  robotsNoindex: false,
  hasLocalBusiness: false,
  cityOnHome: false,
}

const LINKS = prospectLinks('https://leads.cnx-solutions.fr', {
  token: 'A'.repeat(43),
  unsubscribeToken: 'B'.repeat(43),
})

function input(overrides: Partial<ProspectEmailInput> = {}): ProspectEmailInput {
  return {
    to: 'contact@plomberie-du-lac.fr',
    company: { name: 'PLOMBERIE DU LAC', createdOn: '2026-11-18', town: 'TROYES' },
    domain: 'plomberie-du-lac.fr',
    report: buildReport(SITE, pageSubjects('43.22A', 'TROYES'), '2026-12-20'),
    links: LINKS,
    ...overrides,
  }
}

describe('renderProspectEmail — le gabarit (MAIL-1)', () => {
  const email = renderProspectEmail(input())

  it('nomme les trois pires constats, le lien de l audit et trois pages', () => {
    expect(email.subject).toBe('plomberie-du-lac.fr : 3 points à revoir sur votre site')
    expect(email.text).toContain('- Votre site n’est pas sécurisé')
    expect(email.text).toContain(`L’audit complet tient en une page : ${LINKS.audit}`)
    expect(email.text).toContain('- Plombier à Troyes : dépannage rapide et devis gratuit')
    expect(email.html).toContain(`href="${LINKS.audit}"`)
  })

  it('porte les trois mentions de R8, dans le HTML comme dans le texte', () => {
    for (const part of [email.html, email.text]) {
      expect(part).toContain('Pourquoi vous recevez ce message')
      expect(part).toContain('répertoire Sirene depuis le 18 novembre 2026')
      expect(part).toContain('Vos données')
      expect(part).toContain(LINKS.privacy)
      expect(part).toContain('Ne plus recevoir nos messages')
      expect(part).toContain(LINKS.unsubscribePage)
    }
  })

  it('se desinscrit en un clic depuis la messagerie (RFC 8058)', () => {
    expect(email.headers).toEqual({
      'List-Unsubscribe': `<${LINKS.unsubscribeOneClick}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    })
  })

  it('n a aucune image : ni pixel, ni image distante (R9)', () => {
    expect(email.html).not.toMatch(/<img|url\(|background=/i)
  })
})

describe('renderProspectEmail — refuse de se rendre sans ses mentions (R8)', () => {
  it('sans lien de desinscription, de confidentialite, d audit ou de clic unique', () => {
    for (const key of ['unsubscribePage', 'privacy', 'audit', 'unsubscribeOneClick'] as const) {
      for (const bad of ['', 'javascript:alert(1)']) {
        expect(() => renderProspectEmail(input({ links: { ...LINKS, [key]: bad } })), `${key}=${bad}`).toThrow(/incomplet/)
      }
    }
  })

  it('sans nom, sans date de creation ou sans site', () => {
    expect(() => renderProspectEmail(input({ company: { name: ' ', createdOn: '2026-11-18', town: null } }))).toThrow(/nom/)
    expect(() => renderProspectEmail(input({ company: { name: 'X', createdOn: '18/11/2026', town: null } }))).toThrow(/date/)
    expect(() => renderProspectEmail(input({ domain: '' }))).toThrow(/site/)
  })
})

describe('renderProspectEmail — tout texte venu d ailleurs est echappe (R13)', () => {
  it('le nom, la ville et le site ne glissent ni script ni lien', () => {
    const email = renderProspectEmail(
      input({
        company: { name: '<script>alert(1)</script>', createdOn: '2026-11-18', town: '<a href="https://piege.fr">X</a>' },
        domain: '"><img src=x onerror=alert(1)>',
        report: buildReport(SITE, pageSubjects('43.22A', '<a href="https://piege.fr">X</a>'), '2026-12-20'),
      }),
    )
    expect(email.html).not.toContain('<script')
    expect(email.html).not.toContain('<a href="https://piege.fr"')
    expect(email.html).not.toMatch(/<img/i)
    expect(email.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })
})

describe('les corrections de l operateur (MAIL-4)', () => {
  it('l objet corrige remplace celui du gabarit, sur une seule ligne', () => {
    expect(renderProspectEmail(input({ subject: '  Votre site,\r\nBcc: piege@exemple.fr  ' })).subject).toBe('Votre site, Bcc: piege@exemple.fr')
    expect(renderProspectEmail(input({ subject: '   ' })).subject).toBe('plomberie-du-lac.fr : 3 points à revoir sur votre site')
  })

  it('le nom corrige reste echappe', () => {
    const email = renderProspectEmail(input({ company: { name: 'Plomberie <b>du Lac</b>', createdOn: '2026-11-18', town: 'TROYES' } }))
    expect(email.html).toContain('Plomberie &lt;b&gt;du Lac&lt;/b&gt;')
  })
})

describe('renderReminderEmail — la relance (MAIL-7)', () => {
  const reminder = renderReminderEmail(input())

  it('est courte : le lien de l audit, et la promesse d etre la derniere', () => {
    expect(reminder.subject).toBe('plomberie-du-lac.fr : l’audit de votre site, pour mémoire')
    expect(reminder.text).toContain(LINKS.audit)
    expect(reminder.text).toContain('ce message est le dernier')
    expect(reminder.text).not.toContain('trois pages que nous écririons')
    expect(reminder.text.length).toBeLessThan(renderProspectEmail(input()).text.length)
  })

  it('porte les memes trois mentions, et dit qu elle est le dernier message', () => {
    for (const part of [reminder.html, reminder.text]) {
      expect(part).toContain('Pourquoi vous recevez ce message')
      expect(part).toContain('un premier message, et ce rappel, le dernier')
      expect(part).toContain(LINKS.privacy)
      expect(part).toContain(LINKS.unsubscribePage)
    }
    expect(reminder.headers['List-Unsubscribe']).toBe(`<${LINKS.unsubscribeOneClick}>`)
    expect(reminder.html).not.toMatch(/<img|url\(|background=/i)
  })

  it('refuse, elle aussi, de partir sans lien de desinscription', () => {
    expect(() => renderReminderEmail(input({ links: { ...LINKS, unsubscribePage: '' } }))).toThrow(/incomplet/)
  })
})
