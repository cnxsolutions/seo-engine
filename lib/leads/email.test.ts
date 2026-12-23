import { describe, expect, it } from 'vitest'
import { buildReport, type SiteObservation } from '@/src/core/domain/leads/audit'
import { renderProspectEmail, renderReminderEmail, type ProspectEmailInput } from './email'
import { prospectLinks } from './links'

const SITE: SiteObservation = {
  siteUrl: 'https://plomberie-du-lac.fr/',
  https: false,
  responseMs: 900,
  title: 'Accueil',
  titleSaysMore: false,
  metaDescription: '',
  wordCount: 90,
  internalPages: 2,
  sitemapPages: null,
  hasViewport: true,
  robotsNoindex: false,
  phoneTappable: null,
}

const GOOD_SITE: SiteObservation = {
  ...SITE,
  https: true,
  title: 'Plombier à Troyes — Plomberie du Lac',
  titleSaysMore: true,
  metaDescription: 'Dépannage, installation et entretien de plomberie à Troyes, devis gratuit sous 24 heures.',
  wordCount: 600,
  internalPages: 5,
}

const LINKS = prospectLinks('https://leads.cnx-solutions.fr', {
  token: 'A'.repeat(43),
  unsubscribeToken: 'B'.repeat(43),
})

function input(overrides: Partial<ProspectEmailInput> = {}): ProspectEmailInput {
  return {
    to: 'contact@plomberie-du-lac.fr',
    companyName: 'PLOMBERIE DU LAC',
    domain: 'plomberie-du-lac.fr',
    report: buildReport(SITE, '2026-12-20'),
    links: LINKS,
    ...overrides,
  }
}

describe('renderProspectEmail — le gabarit (MAIL-1)', () => {
  const email = renderProspectEmail(input())

  it('nomme les trois pires constats, sans les expliquer, et mene au detail', () => {
    expect(email.subject).toBe('Votre site plomberie-du-lac.fr')
    expect(email.text).toContain('- Votre site s’affiche « Non sécurisé »\n- Votre titre dans Google se limite à votre nom\n- Votre accueil tient en 90 mots\n')
    expect(email.text).toContain(`Voir le détail : ${LINKS.audit}`)
    expect(email.html).toContain(`href="${LINKS.audit}"`)
  })

  it('reste court : moins de 150 mots, liens et mentions compris', () => {
    expect(email.text.split(/\s+/).length).toBeLessThan(150)
  })

  it('ne dit rien de la facon dont CNX prospecte', () => {
    const clean = renderProspectEmail(input({ report: buildReport(GOOD_SITE, '2026-12-20') }))
    for (const sent of [email, clean, renderReminderEmail(input())]) {
      for (const part of [sent.subject, sent.html, sent.text]) {
        expect(part).not.toMatch(/sirene|insee|afnic|inpi|registre|répertoire|robot|publie|création de PLOMBERIE|félicitations|démarrent|nouvelle/i)
      }
    }
  })

  it('un site sans rien a corriger se le voit dire', () => {
    const clean = renderProspectEmail(input({ report: buildReport(GOOD_SITE, '2026-12-20') }))
    expect(clean.text).toContain('il est bien construit')
    expect(clean.text).not.toContain('coûter des clients')
    expect(clean.html).not.toContain('<ul')
  })

  it('dit qui ecrit, a qui et pourquoi, et mene aux droits et a la sortie (R8), en HTML comme en texte', () => {
    for (const part of [email.html, email.text]) {
      expect(part).toContain('CNX Solutions écrit à PLOMBERIE DU LAC pour lui proposer ses services')
      expect(part).toContain('Vos données et vos droits')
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

  it('sans nom ou sans site', () => {
    expect(() => renderProspectEmail(input({ companyName: ' ' }))).toThrow(/nom/)
    expect(() => renderProspectEmail(input({ domain: '' }))).toThrow(/site/)
  })
})

describe('renderProspectEmail — tout texte venu d ailleurs est echappe (R13)', () => {
  it('le nom et le site ne glissent ni script ni lien', () => {
    const email = renderProspectEmail(
      input({
        companyName: '<script>alert(1)</script><a href="https://piege.fr">X</a>',
        domain: '"><img src=x onerror=alert(1)>',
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
    expect(renderProspectEmail(input({ subject: '   ' })).subject).toBe('Votre site plomberie-du-lac.fr')
  })

  it('le nom corrige reste echappe', () => {
    const email = renderProspectEmail(input({ companyName: 'Plomberie <b>du Lac</b>' }))
    expect(email.html).toContain('Plomberie &lt;b&gt;du Lac&lt;/b&gt;')
  })
})

describe('renderReminderEmail — la relance (MAIL-7)', () => {
  const reminder = renderReminderEmail(input())

  it('est courte : le lien de l audit, et la promesse d etre la derniere', () => {
    expect(reminder.subject).toBe('Votre site plomberie-du-lac.fr, suite')
    expect(reminder.text).toContain(LINKS.audit)
    expect(reminder.text).toContain('nous ne vous écrirons plus')
    expect(reminder.text.length).toBeLessThan(renderProspectEmail(input()).text.length)
  })

  it('porte les memes mentions', () => {
    for (const part of [reminder.html, reminder.text]) {
      expect(part).toContain('CNX Solutions écrit à PLOMBERIE DU LAC pour lui proposer ses services')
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
