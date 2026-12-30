import { describe, expect, it } from 'vitest'
import { buildReport, type AuditFindings, type SiteObservation } from '@/src/core/domain/leads/audit'
import { ABSENT_PLACE, BEHIND } from '@/src/core/domain/leads/audit.fixture'
import { TOOL_IDS } from '@/src/core/domain/leads/launch'
import { readSignature } from '@/src/core/domain/leads/signature'
import { renderProspectEmail, renderReminderEmail } from './email'
import type { ProspectEmailInput } from './email-outgoing'
import { TOOL_TEXT } from './launch-text'
import { prospectLinks } from './links'

const WAITING: SiteObservation = {
  state: 'announced', announcement: 'bientôt en ligne',
  siteUrl: 'https://plomberie-fictive.test/', https: true, responseMs: 300, title: 'Plomberie Fictive', titleSaysMore: false, metaDescription: '',
  wordCount: 12, internalPages: 1, sitemapPages: null, hasViewport: true, robotsNoindex: false, phoneTappable: null,
}
const HIDDEN: SiteObservation = { ...WAITING, state: 'hidden', announcement: null, robotsNoindex: true }

function input(site: SiteObservation = WAITING, findings?: AuditFindings, activity: string | null = '43.22A', overrides: Partial<ProspectEmailInput> = {}): ProspectEmailInput {
  return {
    to: 'contact@plomberie-fictive.test',
    companyName: 'PLOMBERIE FICTIVE',
    domain: 'plomberie-fictive.test',
    report: buildReport(site, '2026-12-30', findings, activity),
    links: prospectLinks('https://leads.example.test', { token: 'A'.repeat(43), unsubscribeToken: 'B'.repeat(43) }),
    signature: readSignature({ signatureName: 'Camille', signaturePhone: '0123456789' }),
    ...overrides,
  }
}
const withRival = (rival: Partial<typeof ALPHA> = {}): AuditFindings => {
  const leader = { ...ALPHA, ...rival }
  return { ...BEHIND, place: { ...ABSENT_PLACE, leaders: [leader], competitor: leader } }
}
const ALPHA = { rank: 1, name: 'Alpha', website: 'https://alpha.example/', rating: 4.9 as number | null, reviews: 130 as number | null }

describe('l e-mail d un site en preparation (P10)', () => {
  it('cite sa page, montre un concurrent en chiffres, puis ce que CNX peut preparer', () => {
    const { subject, text, html } = renderProspectEmail(input(WAITING, withRival()))
    expect(subject).toBe('«\u00a0plombier Troyes\u00a0» : préparez votre ouverture, un concurrent a déjà 130 avis')
    expect(text).toContain('Le 30 décembre 2026, plomberie-fictive.test disait «\u00a0bientôt en ligne\u00a0». C’est le bon moment pour préparer la suite.')
    expect(text).toContain('130 avis. Alpha : 1er sur Google Maps, noté 4,9 sur 5, 55 pages sur son site.')
    expect(text.replace(/[\u00a0\u202f]/g, ' ')).toContain('1 à 15 clients par mois.')
    expect(text).toContain('- Être trouvé dès l’ouverture : Votre fiche Google, une page par service, vos premiers avis.')
    expect(text).toContain('- Un logiciel pour vos devis et vos chantiers : Devis depuis le téléphone, planning des chantiers, relances. L’IA rédige le devis à partir de vos notes. Vous validez.')
    expect(text).toContain('Refaire la recherche sur Google Maps : https://www.google.com/maps/search/')
    expect(html).toContain('>130 avis<')
  })

  it('sans recherche locale, montre l etude, sa source, et aucun concurrent', () => {
    const { subject, text } = renderProspectEmail(input())
    expect(subject).toBe('plomberie-fictive.test : soyez trouvé dès l’ouverture')
    expect(text).toContain('73 % des pages dans les dix premiers résultats de Google ont plus de 3 ans.\nÉtude Ahrefs, 2025 : 1,3 million de recherches aux États-Unis.')
    expect(text).not.toMatch(/concurrent|Google Maps/)
  })

  it('cache a Google : dit ce qui a ete lu, et que c est normal avant l ouverture', () => {
    const { subject, text } = renderProspectEmail(input(HIDDEN))
    expect(subject).toBe('plomberie-fictive.test : votre site est encore caché à Google')
    expect(text).toContain('plomberie-fictive.test demandait encore à Google de ne pas l’afficher. C’est normal avant l’ouverture, et à retirer le jour venu.')
    expect(text).not.toContain('disait')
  })

  it('sans avis lus chez le concurrent, montre sa place, jamais un zero', () => {
    const { subject, text } = renderProspectEmail(input(WAITING, withRival({ reviews: null, rating: null })))
    expect(subject).toContain('un concurrent est déjà 1er')
    expect(text).toContain('1er. Alpha : 1er sur Google Maps, 55 pages sur son site.')
    expect(text).not.toMatch(/0 avis|null/)
  })

  it('un nom de personne ou une adresse en guise d enseigne ne se montre pas', () => {
    for (const name of ['Marie Exemple', 'www.piege.example']) {
      const { text, html } = renderProspectEmail(input(WAITING, withRival({ name })))
      expect(text + html).not.toContain(name)
    }
  })

  it('un editeur de logiciels recoit la seule offre d etre trouve', () => {
    const { text } = renderProspectEmail(input(WAITING, undefined, '62.01Z'))
    expect(text.match(/^- /gm)).toHaveLength(1)
    expect(text).not.toContain('L’IA')
  })

  it('la relance, plus courte, porte les memes chiffres et promet d etre la derniere', () => {
    const first = renderProspectEmail(input(WAITING, withRival()))
    const reminder = renderReminderEmail(input(WAITING, withRival()))
    expect(reminder.subject).toBe('«\u00a0plombier Troyes\u00a0» : préparez votre ouverture')
    expect(reminder.text).toContain('130 avis. Alpha')
    expect(reminder.text).toContain('Sinon, nous ne vous écrirons plus.')
    expect(reminder.text.length).toBeLessThan(first.text.length)
  })
})

describe('ce qui ne se coupe jamais vaut aussi pour lui (R8, R9, R13)', () => {
  const emails = [renderProspectEmail, renderReminderEmail]

  it('dit qui ecrit et pourquoi, ou sont les droits, comment ne plus rien recevoir ; aucune image', () => {
    for (const render of emails) {
      const { html, text, headers } = render(input())
      expect(text).toContain('CNX Solutions écrit à PLOMBERIE FICTIVE pour lui proposer ses services de création de site, de référencement et de logiciels sur mesure.')
      expect(text).toContain('https://leads.example.test/confidentialite')
      expect(text).toContain(`https://leads.example.test/desinscription/${'B'.repeat(43)}`)
      expect(headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click')
      expect(html).not.toMatch(/<img|background-image|url\(/)
      expect(text).toContain('Camille\nCNX Solutions, ')
    }
  })

  it('sans signature, ou avec un lien qui n en est pas un, ne se rend pas', () => {
    const links = input().links
    for (const render of emails) {
      expect(() => render(input(WAITING, undefined, null, { signature: null }))).toThrow('la signature manque')
      expect(() => render(input(WAITING, undefined, null, { links: { ...links, unsubscribePage: 'javascript:alert(1)' } }))).toThrow('lien de désinscription')
    }
  })

  it('echappe le nom de l entreprise et celui du concurrent', () => {
    for (const render of emails) {
      const { html } = render(input(WAITING, withRival({ name: 'Alpha <b>gras</b>' }), null, { companyName: '<script>x</script>' }))
      expect(html).not.toMatch(/<script>|<b>gras/)
    }
  })

  it('ne dit jamais comment CNX trouve ses prospects', () => {
    for (const render of emails) expect(render(input(WAITING, withRival())).text).not.toMatch(/Sirene|Insee|AFNIC|INPI|immatricul|vient d.être créée/i)
  })
})

describe('les textes des outils', () => {
  it('chacun est complet, et aucun ne promet que l IA decide seule', () => {
    for (const id of TOOL_IDS) {
      const { title, short, items, ai } = TOOL_TEXT[id]
      expect(title.startsWith('Un'), id).toBe(true)
      expect(short.length, id).toBeLessThan(70)
      expect(items, id).toHaveLength(3)
      expect(ai, id).toMatch(/^L’IA .+\.$/)
      expect([title, short, ai, ...items].join(' '), id).not.toMatch(/automatiquement|toute seule|santé|médical|patient/i)
    }
  })
})
