import { describe, expect, it } from 'vitest'
import { buildReport, type AuditFindings, type ReadPlace, type SiteObservation } from '@/src/core/domain/leads/audit'
import { ABSENT_PLACE, BEHIND } from '@/src/core/domain/leads/audit.fixture'
import { readSignature } from '@/src/core/domain/leads/signature'
import { renderProspectEmail, renderReminderEmail } from './email'
import type { ProspectEmailInput } from './email-outgoing'
import { exampleEmail } from './email-example'
import { prospectLinks } from './links'

const SITE: SiteObservation = {
  state: 'open', announcement: null,
  siteUrl: 'https://plomberie-du-lac.fr/',
  https: true,
  responseMs: 900,
  title: 'Plombier à Troyes — Plomberie du Lac',
  titleSaysMore: true,
  metaDescription: 'Dépannage, installation et entretien de plomberie à Troyes, devis gratuit sous 24 heures.',
  wordCount: 600,
  internalPages: 3,
  sitemapPages: null,
  hasViewport: true,
  robotsNoindex: false,
  phoneTappable: null,
}

const LINKS = prospectLinks('https://leads.cnx-solutions.fr', {
  token: 'A'.repeat(43),
  unsubscribeToken: 'B'.repeat(43),
})
const SIGNATURE = readSignature({ signatureName: 'Camille', signaturePhone: '0123456789' })

function input(overrides: Partial<ProspectEmailInput> = {}): ProspectEmailInput {
  return {
    to: 'contact@plomberie-du-lac.fr',
    companyName: 'PLOMBERIE DU LAC',
    domain: 'plomberie-du-lac.fr',
    report: buildReport(SITE, '2026-12-20', BEHIND),
    links: LINKS,
    signature: SIGNATURE,
    ...overrides,
  }
}

const placed = (place: Partial<ReadPlace>, findings: Partial<AuditFindings> = {}) =>
  input({ report: buildReport(SITE, '2026-12-20', { ...BEHIND, ...findings, place: { ...ABSENT_PLACE, ...place } }) })
const RANKED = { outcome: 'ranked' as const, rank: 14, own: { name: 'Plomberie du Lac', rating: 4.1, reviews: 12, website: null } }

describe('renderProspectEmail — le gabarit (MAIL-1, P9c)', () => {
  const email = renderProspectEmail(input())

  it('dit la place du prospect, celle du premier, puis les chiffres', () => {
    expect(email.subject).toBe('«\u00a0plombier Troyes\u00a0» : on ne vous trouve pas')
    expect(email.text).toContain('Votre entreprise n’est pas dans les 57 premiers résultats, et nous n’avons trouvé aucune fiche à votre nom.')
    expect(email.text).toContain('Vous : Absent, aucun avis\nAlpha : 1er, 130 avis · 4,9\nPages sur le site : 4 pour vous, 55 pour lui\nAffichage sur téléphone : 2,4 s pour vous, 7,7 s pour lui\nRelevé le 19 décembre 2026.')
    expect(email.text).toContain('Par quoi commencer : créer votre fiche Google.')
    for (const figure of ['Absent', 'aucun avis', '1er', '130 avis · 4,9', '55', '2,4 s']) expect(email.html).toContain(`>${figure}<`)
  })

  it('dit combien de clients, et le calcul qui le donne (A7)', () => {
    const text = email.text.replace(/[\u00a0\u202f]/g, ' ')
    expect(text).toContain('1 à 15 clients par mois. Ce que peut vous amener une des trois premières places sur Google.')
    expect(text).toContain('Calcul : 100 à 1 000 recherches par mois × 12 à 15 % de clics × 1 appel pour 10 visiteurs. Une estimation, pas une promesse.')
    expect(email.html).toContain('>1 à 15 clients par mois<')
    expect(renderReminderEmail(input()).text).toContain('1 à 15 clients par mois.')
  })

  it('un petit volume se compte par an', () => {
    const { text } = renderProspectEmail(placed({}, { demand: { low: 10, high: 100, readOn: '2026-12-19' } }))
    expect(text).toContain('1 à 18 clients par an.')
    expect(text).toContain('10 à 100 recherches par mois × 12 mois')
  })

  it('sans volume, ou deja parmi les trois premiers : pas un mot sur les clients (A7)', () => {
    for (const other of [placed({}, { demand: null }), placed({ ...RANKED, rank: 2 })]) {
      for (const sent of [renderProspectEmail(other), renderReminderEmail(other)]) expect(sent.html + sent.text).not.toMatch(/clients? par (mois|an)|Calcul/)
    }
  })

  it('mene a l audit, et a la recherche pour la refaire (A6)', () => {
    expect(email.text).toContain(`Voir mon audit : ${LINKS.audit}`)
    expect(email.html).toContain(`href="${LINKS.audit}"`)
    expect(email.html).toContain('href="https://www.google.com/maps/search/plombier%20Troyes?hl=fr"')
  })

  it('est signe d une personne qu on peut appeler', () => {
    expect(email.text).toContain('\nCamille\nCNX Solutions, 01 23 45 67 89\n')
    expect(email.html).toContain('href="tel:+33123456789"')
  })

  it('ne met en rouge que le prospect (A8)', () => {
    const red = [...email.html.matchAll(/#a32222[^>]*>([^<]+)</g)].map(([, text]) => text)
    expect(red).toEqual(['Absent', 'aucun avis', '4'])
  })

  it('reste court : moins de 215 mots, liens et mentions compris', () => {
    expect(email.text.split(/\s+/).length).toBeLessThan(215)
  })

  it('ne dit rien de la facon dont CNX prospecte', () => {
    for (const sent of [email, renderReminderEmail(input())]) {
      for (const part of [sent.subject, sent.html, sent.text]) {
        expect(part).not.toMatch(/sirene|insee|afnic|inpi|registre|répertoire|robot|publie|création de PLOMBERIE|félicitations|démarrent|nouvelle/i)
      }
    }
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

describe('renderProspectEmail — l objet suit le premier ecart', () => {
  const subject = (place: Partial<ReadPlace>, findings: Partial<AuditFindings> = {}) => renderProspectEmail(placed(place, findings)).subject.split(' : ')[1]

  it.each([
    ['plus bas dans la liste', RANKED, {}, 'vous arrivez 14e'],
    ['une fiche hors de la liste', { ...RANKED, outcome: 'unranked' as const, rank: null }, {}, 'vous n’êtes pas dans les 57 premiers'],
    ['deuxieme, loin en avis', { ...RANKED, rank: 2 }, {}, '130 avis pour un concurrent, 12 pour vous'],
    ['deuxieme, moins bien note', { ...RANKED, rank: 2, own: { ...RANKED.own, reviews: 120 } }, {}, 'un concurrent est noté 4,9, vous 4,1'],
    ['place incertaine', { outcome: 'unsure' as const }, {}, '55 pages sur le site d’un concurrent, 4 sur le vôtre'],
    ['place incertaine, site lent', { outcome: 'unsure' as const }, { rivalPages: null, rivalTest: BEHIND.test, test: BEHIND.rivalTest }, 'le site d’un concurrent s’affiche en 2,4 s, le vôtre en 7,7 s'],
  ])('%s', (_what, place, findings, expected) => {
    expect(subject(place, findings)).toBe(expected)
  })

  it('une place incertaine n est pas dite « Absent »', () => {
    const email = renderProspectEmail(placed({ outcome: 'unsure' }))
    expect(email.html).not.toMatch(/Absent|aucun avis/)
    expect(email.text).toContain('Alpha arrive 1er.')
  })

  it('« Votre site est bon » ne contredit aucun chiffre', () => {
    const good = 'Votre site est bon. Vos clients ne le trouvent pas.'
    expect(renderProspectEmail(placed({}, { rivalPages: 5 })).text).toContain(good)
    expect(renderProspectEmail(input()).text).not.toContain(good)
  })
})

describe('renderProspectEmail — refuse de se rendre', () => {
  it('sans ecart prouve (A5)', () => {
    const none = [
      input({ report: buildReport(SITE, '2026-12-20') }),
      placed({ competitor: null }),
      placed({ ...RANKED, rank: 1 }),
      placed({ ...RANKED, rank: 2, own: { ...RANKED.own, rating: 4.9, reviews: 120 } }, { rivalPages: 5 }),
    ]
    for (const refused of none) {
      expect(() => renderProspectEmail(refused)).toThrow(/écart/)
      expect(() => renderReminderEmail(refused)).toThrow(/écart/)
    }
  })

  it('sans signature', () => {
    expect(() => renderProspectEmail(input({ signature: null }))).toThrow(/signature/)
  })

  it('sans lien de desinscription, de confidentialite, d audit ou de clic unique (R8)', () => {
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
  const rivalNamed = (name: string) => placed({ competitor: { ...ABSENT_PLACE.leaders[0], name, website: 'https://alpha.example/' } })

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

  it('l enseigne du concurrent non plus', () => {
    for (const make of [renderProspectEmail, renderReminderEmail]) {
      const email = make(rivalNamed('<b onclick="x">Alpha</b>'))
      expect(email.html).not.toContain('<b onclick')
      expect(email.html).toContain('&lt;b onclick=&quot;x&quot;&gt;Alpha&lt;/b&gt;')
      expect(make(rivalNamed('Alpha\r\n\r\nVotre compte est bloqué')).text).toContain('Alpha Votre compte est bloqué : 1er')
    }
  })

  it('une enseigne qu une messagerie changerait en lien n est pas montree', () => {
    for (const name of ['www.piege.fr', 'Alpha (https://piege.fr/x)', 'Plombier-Troyes.com', 'Alpha 06 12 34 56 78']) {
      const email = renderProspectEmail(rivalNamed(name))
      for (const part of [email.html, email.text]) {
        expect(part).toContain('Un confrère')
        expect(part).not.toContain(name)
      }
    }
    expect(renderProspectEmail(rivalNamed('S.A.R.L. Alpha 24/24')).text).toContain('S.A.R.L. Alpha 24/24 : 1er')
  })

  it('l enseigne d une personne reste cachee (A8)', () => {
    expect(renderProspectEmail(rivalNamed('Marie Dupont')).html).not.toContain('Dupont')
  })
})

describe('les corrections de l operateur (MAIL-4)', () => {
  it('l objet corrige remplace celui du gabarit, sur une seule ligne', () => {
    expect(renderProspectEmail(input({ subject: '  Votre site,\r\nBcc: piege@exemple.fr  ' })).subject).toBe('Votre site, Bcc: piege@exemple.fr')
    expect(renderProspectEmail(input({ subject: '   ' })).subject).toContain('on ne vous trouve pas')
  })

  it('le nom corrige reste echappe', () => {
    const email = renderProspectEmail(input({ companyName: 'Plomberie <b>du Lac</b>' }))
    expect(email.html).toContain('Plomberie &lt;b&gt;du Lac&lt;/b&gt;')
  })
})

describe('renderReminderEmail — la relance (MAIL-7)', () => {
  const reminder = renderReminderEmail(input())

  it('est courte : l essentiel, le lien de l audit, et la promesse d etre la derniere', () => {
    expect(reminder.subject).toBe('«\u00a0plombier Troyes\u00a0» : votre audit est toujours en ligne')
    expect(reminder.text).toContain('Alpha : 1er, 130 avis · 4,9')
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

describe('l exemple envoye a CNX', () => {
  it('est le vrai gabarit, sans personne a desinscrire', () => {
    const example = exampleEmail({ to: 'contact@cnx-solutions.fr', signature: SIGNATURE!, origin: 'https://leads.cnx-solutions.fr', today: '2026-12-29' })
    expect(example.subject).toMatch(/^\[Exemple\] «/)
    expect(example.html).toContain('Exemple Dépannage')
    expect(example.headers).toEqual({})
    const links = [...example.html.matchAll(/href="(https:[^"]+)"/g)].map(([, href]) => href)
    expect(new Set(links)).toEqual(new Set(['https://leads.cnx-solutions.fr/confidentialite', 'https://www.google.com/maps/search/plombier%20Troyes?hl=fr']))
  })
})
