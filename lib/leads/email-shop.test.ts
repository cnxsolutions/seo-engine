import { describe, expect, it } from 'vitest'
import { buildReport, type AuditFindings, type ReadShop, type SiteObservation } from '@/src/core/domain/leads/audit'
import { SHOP_BEHIND, UNLISTED_SHOP } from '@/src/core/domain/leads/audit.fixture'
import { readSignature } from '@/src/core/domain/leads/signature'
import { renderProspectEmail, renderReminderEmail } from './email'
import type { ProspectEmailInput } from './email-outgoing'
import { prospectLinks } from './links'

const SITE: SiteObservation = {
  state: 'open', announcement: null,
  siteUrl: 'https://couleurs-du-lac.example/',
  https: true,
  responseMs: 900,
  title: 'Couleurs du Lac : peintures et vernis en ligne',
  titleSaysMore: true,
  metaDescription: 'Peintures, vernis et laques en ligne, livrés chez vous en 48 heures, conseils par téléphone.',
  wordCount: 600,
  internalPages: 3,
  sitemapPages: 27,
  hasViewport: true,
  robotsNoindex: false,
  phoneTappable: null,
}
const LINKS = prospectLinks('https://leads.cnx-solutions.fr', { token: 'A'.repeat(43), unsubscribeToken: 'B'.repeat(43) })

function input(shop: Partial<ReadShop> = {}, findings: Partial<AuditFindings> = {}, site: Partial<SiteObservation> = {}): ProspectEmailInput {
  return {
    to: 'contact@couleurs-du-lac.example',
    companyName: 'COULEURS DU LAC',
    domain: 'couleurs-du-lac.example',
    report: buildReport({ ...SITE, ...site }, '2026-12-20', { ...SHOP_BEHIND, shop: { ...UNLISTED_SHOP, ...shop }, ...findings }),
    links: LINKS,
    signature: readSignature({ signatureName: 'Camille', signaturePhone: '0123456789' }),
  }
}
const RIVAL = UNLISTED_SHOP.rival!
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ')

describe('l e-mail d une boutique en ligne (P9f, F2)', () => {
  const email = renderProspectEmail(input())
  const text = plain(email.text)

  it('dit sa place sur Google, celle de la premiere boutique comparable, puis les chiffres', () => {
    expect(plain(email.subject)).toBe('« laque satinée » : vous n’êtes pas en première page de Google')
    expect(text).toContain('Nous avons cherché « laque satinée » sur Google, comme le ferait un client. Votre boutique n’est pas sur la première page.')
    expect(text).toContain('Vous : Pas en 1re page, 21 produits en ligne\nAtelier des Laques : 2e, 4 465 produits en ligne\nPage pour ce produit : pas trouvée pour vous, oui pour lui\nAffichage sur téléphone : 6,5 s pour vous, 5,3 s pour lui\nRelevé le 19 décembre 2026.')
    expect(text).toContain('La réponse de l’IA de Google renvoie aussi vers lui.')
    expect(text).toContain('Par quoi commencer : créer une page « laque satinée ».')
  })

  it('le calcul affiche redonne le chiffre (A7)', () => {
    expect(text).toContain('8 à 360 visites par mois. Ce que peut vous amener une des trois premières places sur Google.')
    expect(text).toContain('Calcul : 1 000 à 10 000 recherches par mois × 0,8 à 3,6 % de clics. Une estimation, pas une promesse.')
    expect([1_000 * 0.008, 10_000 * 0.036]).toEqual([8, 360])
    expect(plain(email.html)).toContain('>8 à 360 visites par mois<')
  })

  it('sans reponse de l IA, les clics sont plus nombreux, et rien ne dit qu elle le cite', () => {
    const quiet = plain(renderProspectEmail(input({ ai: 'none' })).text)
    expect(quiet).toContain('58 à 2 260 visites par mois.')
    expect(quiet).toContain('× 5,8 à 22,6 % de clics')
    expect(quiet).not.toContain('IA de Google')
  })

  it('sans volume, ou deja parmi les trois premiers : aucun nombre de visites (A7)', () => {
    for (const other of [input({}, { demand: null }), input({ rank: 3, rival: { ...RIVAL, rank: 1 } })]) {
      for (const sent of [renderProspectEmail(other), renderReminderEmail(other)]) expect(sent.html + sent.text).not.toMatch(/visites? par (mois|an)|Calcul/)
    }
  })

  it('mene a l audit, et a la recherche pour la refaire (A6)', () => {
    expect(text).toContain(`Voir mon audit : ${LINKS.audit}`)
    expect(email.html).toContain(`href="${LINKS.audit}"`)
    expect(text).toContain('https://www.google.fr/search?q=laque+satin%C3%A9e&hl=fr&gl=fr')
  })

  it.each([
    ['plus bas', input({ rank: 5 }), 'vous arrivez 5e sur Google'],
    ['deuxieme, sans page a elle', input({ rank: 2, rival: { ...RIVAL, rank: 1 } }), 'un concurrent a une page pour ce produit'],
    ['deuxieme, plus lente', input({ rank: 2, rival: { ...RIVAL, rank: 1 }, shelf: { products: 21, page: true } }), 'la boutique d’un concurrent s’affiche en 5,3 s, la vôtre en 6,5 s'],
    ['cachee a Google', input({ rival: null }, {}, { robotsNoindex: true }), 'votre boutique demande à Google de ne pas l’afficher'],
    ['inconnue de Google', input({ known: false }), 'Google ne montre aucune page de votre boutique'],
  ])('l objet suit le premier ecart : %s', (_what, sent, expected) => {
    expect(renderProspectEmail(sent).subject.split(' : ')[1]).toBe(expected)
  })

  it('inconnue de Google : un e-mail meme sans boutique a qui la comparer (B11)', () => {
    const alone = input({ known: false, rival: null })
    const sent = plain(renderProspectEmail(alone).text)
    expect(sent).toContain('Nous avons aussi cherché toutes les pages de votre site : Google n’en montre aucune.')
    expect(sent).toContain('Par quoi commencer : déclarer votre boutique à Google.')
    expect(sent).not.toMatch(/pour lui$|vers lui|concurrent/m)
    expect(renderReminderEmail(alone).text).toContain('Google n’en montre aucune.')
  })

  it('ne met en rouge que le prospect (A8)', () => {
    const red = [...email.html.matchAll(/#a32222[^>]*>([^<]+)</g)].map(([, shown]) => shown)
    expect(red).toEqual(['Pas en 1re page', '21 produits en ligne', 'Pas trouvée', '6,5 s'])
  })

  it('reste court, sans image, et ne dit rien de la facon dont CNX prospecte', () => {
    expect(email.text.split(/\s+/).length).toBeLessThan(230)
    for (const sent of [email, renderReminderEmail(input())]) {
      expect(sent.html).not.toMatch(/<img|url\(|background=/i)
      for (const part of [sent.subject, sent.html, sent.text]) expect(part).not.toMatch(/sirene|insee|afnic|inpi|registre|répertoire|robot|félicitations|nouvelle/i)
    }
  })

  it('porte les mentions et la sortie, relance comprise (R8)', () => {
    for (const sent of [email, renderReminderEmail(input())]) {
      for (const part of [sent.html, sent.text]) {
        expect(part).toContain('CNX Solutions écrit à COULEURS DU LAC pour lui proposer ses services')
        expect(part).toContain(LINKS.privacy)
        expect(part).toContain(LINKS.unsubscribePage)
      }
      expect(sent.headers['List-Unsubscribe']).toBe(`<${LINKS.unsubscribeOneClick}>`)
    }
  })

  it('la relance est plus courte et promet d etre la derniere', () => {
    const reminder = renderReminderEmail(input())
    expect(plain(reminder.subject)).toBe('« laque satinée » : votre audit est toujours en ligne')
    expect(plain(reminder.text)).toContain('Atelier des Laques : 2e, 4 465 produits en ligne')
    expect(reminder.text).toContain('nous ne vous écrirons plus')
    expect(reminder.text.length).toBeLessThan(email.text.length)
  })

  it('refuse de se rendre sans ecart prouve, ou sans signature (A5)', () => {
    const even = { rank: 1, rival: { ...RIVAL, rank: 2 }, shelf: { products: 5_000, page: true } }
    const same = { rivalTest: null, test: null, rivalPages: 20 }
    for (const none of [input({ rival: null }), input(even, same), input({ ...even, shelf: { products: 21, page: true } }, same)]) {
      expect(() => renderProspectEmail(none)).toThrow(/écart/)
      expect(() => renderReminderEmail(none)).toThrow(/écart/)
    }
    expect(() => renderProspectEmail({ ...input(), signature: null })).toThrow(/signature/)
  })
})

describe('l e-mail d une boutique — tout texte venu d ailleurs (R13, A8)', () => {
  it('la recherche et l enseigne sont echappees', () => {
    const { html } = renderProspectEmail(input({ query: '<b onclick="x">laque</b>', rival: { ...RIVAL, host: 'atelier-b-des-laques.example', title: 'Atelier <b> des Laques' } }))
    expect(html).not.toMatch(/<b[ >]/)
    expect(html).toContain('&lt;b onclick=&quot;x&quot;&gt;laque&lt;/b&gt;')
  })

  it('une personne n est pas nommee, et son site n est nulle part', () => {
    const { html, text } = renderProspectEmail(input({ rival: { ...RIVAL, host: 'marie-exemple.test', url: 'https://marie-exemple.test/laque-satinee', title: 'Marie Exemple' } }))
    expect(html + text).not.toMatch(/marie/i)
    expect(text).toContain('Une autre boutique : 2e')
  })
})
