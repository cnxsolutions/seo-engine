import { describe, expect, it } from 'vitest'
import {
  announcement,
  classifySite,
  findPhones,
  findSirens,
  findSiteEmails,
  hasSite,
  homeFacts,
  infoPageLinks,
  isAtSite,
  isSocialPage,
  phoneTappable,
  pickEmail,
  productPageLinks,
  SITE_CLASSES,
  siteHost,
  siteState,
  titleSaysMore,
  visibleText,
  type HomePage,
} from './site'

// Fictitious numbers with a valid key: 912345675, 880000013. 123456789 has none.

describe('visibleText', () => {
  it('ne garde que le texte lu, entites decodees', () => {
    expect(visibleText('<p>Plomberie &amp; chauffage</p><script>var a = "<p>x</p>"</script><style>p{}</style><!-- note --> à Troyes')).toBe(
      'Plomberie & chauffage à Troyes',
    )
  })
})

describe('findSirens — la preuve (R5)', () => {
  it.each([
    ['SIREN : 912 345 675', '912345675'],
    ['Siret 912345675 00012', '912345675'],
    ['SIRET : 91234567500012', '912345675'],
    ['RCS Troyes 912.345.675', '912345675'],
    ['R.C.S. de Paris B 912 345 675', '912345675'],
    ['Immatriculée sous le numéro 912-345-675', '912345675'],
    ['N° TVA intracommunautaire : FR 12 912345675', '912345675'],
    ['TVA FR12912345675', '912345675'],
    ['SAS au capital de 1 000 euros, 912 345 675 RCS Troyes', '912345675'],
    ['912 345 675 – R.C.S. Troyes', '912345675'],
    ['912345675 au RCS de Troyes', '912345675'],
  ])('lit %s', (text, siren) => {
    expect(findSirens(text)).toEqual([siren])
  })

  it('refuse un nombre sans le mot qui l annonce, ou sans cle valide', () => {
    expect(findSirens('Commande 912 345 675 expediee')).toEqual([])
    expect(findSirens('Commande 912 345 675 expediee, voir le RCS')).toEqual([])
    expect(findSirens('SIREN : 123 456 789')).toEqual([])
  })

  it('ne lit pas un numero de telephone ni un nombre plus long', () => {
    expect(findSirens('SIRET, tél. 03 25 12 34 56 ou 0325123456')).toEqual([])
    expect(findSirens('SIREN 9123456751')).toEqual([])
  })

  it('rend chaque SIREN une fois, plusieurs s il y en a', () => {
    expect(findSirens('SIREN 912 345 675 — SIRET 912 345 675 00012 — Hébergeur : RCS 880 000 013')).toEqual(['912345675', '880000013'])
  })
})

describe('adresses publiees sur le site (R4)', () => {
  const hosts = ['plomberie-dulac.fr']

  it('lit les liens et le texte, y compris &#64; et %40', () => {
    const html = `
      <a href="mailto:Contact@Plomberie-Dulac.fr?subject=Devis">écrire</a>
      <p>jean.dulac&#64;plomberie-dulac.fr</p>
      <a href="mailto:devis%40plomberie-dulac.fr">devis</a>`
    expect(findSiteEmails(html, hosts)).toEqual(['contact@plomberie-dulac.fr', 'jean.dulac@plomberie-dulac.fr', 'devis@plomberie-dulac.fr'])
  })

  it('ne garde que celles du domaine du site, jamais une messagerie ni un fichier', () => {
    const html = '<p>plombier.dulac@gmail.com — webmaster@agence-web.fr — logo@2x.png — x@plomberie-dulac.fr.evil.com</p>'
    expect(findSiteEmails(html, hosts)).toEqual([])
  })

  it('un sous-domaine du site compte, jamais le domaine d une plateforme qui l heberge', () => {
    expect(isAtSite('contact@paris.plomberie-dulac.fr', ['plomberie-dulac.fr'])).toBe(true)
    expect(isAtSite('contact@plomberie-dulac.fr', ['plomberie-dulac.fr', 'boutique.plomberie-dulac.fr'])).toBe(true)
    expect(isAtSite('support@wixsite.com', ['dulac.fr', 'dulac.wixsite.com'])).toBe(false)
    expect(isAtSite('contact@dulac.fr', ['plomberie-dulac.fr'])).toBe(false)
  })

  it('choisit la boite de l entreprise avant celle d une personne', () => {
    expect(pickEmail([{ email: 'jean@a.fr', page: 'p1' }, { email: 'contact@a.fr', page: 'p2' }])).toEqual({ email: 'contact@a.fr', page: 'p2' })
    expect(pickEmail([{ email: 'jean@a.fr', page: 'p1' }])).toEqual({ email: 'jean@a.fr', page: 'p1' })
    expect(pickEmail([])).toBeNull()
  })

  it('siteHost retire www et le point final', () => {
    expect(siteHost('WWW.Exemple.fr.')).toBe('exemple.fr')
  })
})

describe('infoPageLinks', () => {
  it('les mentions legales d abord, puis le contact, du meme site seulement', () => {
    const html = `
      <a href="/contact">Nous contacter</a>
      <a href="https://www.exemple.fr/mentions-legales/">Mentions légales</a>
      <a href="/realisations">Réalisations</a>
      <a href="https://autre.fr/mentions-legales">Mentions</a>
      <a href="/cgv.pdf">CGV</a>
      <a href="mailto:contact@exemple.fr">Contact</a>
      <a href='/qui-sommes-nous'>L'équipe</a>`
    expect(infoPageLinks(html, 'https://exemple.fr/')).toEqual([
      'https://www.exemple.fr/mentions-legales/',
      'https://exemple.fr/contact',
      'https://exemple.fr/qui-sommes-nous',
    ])
  })

  it('reconnait une page par son texte quand l adresse ne dit rien', () => {
    expect(infoPageLinks('<a href="/page-12">Informations légales</a>', 'https://exemple.fr/')).toEqual(['https://exemple.fr/page-12'])
  })
})

describe('productPageLinks (P9f)', () => {
  it('les produits d une boutique, quel que soit son outil, un produit lu une fois', () => {
    const html = [
      '/collections/laques/products/laque-blanche', '/products/laque-blanche?variant=2', '/produit/laque-mate/', '/product-page/laque-bois',
      '/laques/12-laque-brillante.html', '/collections/laques', '/categorie-produit/laques/', '/blog/choisir-sa-laque', 'https://autre.test/products/x',
    ].map((href) => `<a href="${href}">Voir</a>`).join('')
    expect(productPageLinks(html, 'https://exemple.test/', 9)).toEqual([
      'https://exemple.test/collections/laques/products/laque-blanche', 'https://exemple.test/produit/laque-mate/',
      'https://exemple.test/product-page/laque-bois', 'https://exemple.test/laques/12-laque-brillante.html',
    ])
    expect(productPageLinks(html, 'https://exemple.test/', 1)).toHaveLength(1)
  })
})

describe('classifySite (QUAL-2)', () => {
  const words = (count: number) => Array.from({ length: count }, (_, i) => `mot${i}`).join(' ')
  const page = (body: string, overrides: Partial<HomePage> = {}): HomePage => ({
    url: 'https://exemple.fr/',
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body,
    ...overrides,
  })
  const links = '<a href="/a">a</a><a href="/b">b</a><a href="/c">c</a>'
  const viewport = '<meta name="viewport" content="width=device-width">'
  const classify = (body: string, overrides: Partial<HomePage> = {}) => classifySite(homeFacts(page(body, overrides)))

  it('rien a voir : une erreur, ou autre chose que du HTML', () => {
    expect(classify('<p>introuvable</p>', { status: 404 })).toBe('aucun')
    expect(classify('{}', { contentType: 'application/json' })).toBe('aucun')
  })

  it('une page de parking', () => {
    expect(classify(`<title>exemple.fr</title><p>Ce nom de domaine a été réservé par un client de notre société.</p> ${words(40)}`)).toBe('parking')
    expect(classify(`<h1>This domain is for sale!</h1> ${words(40)}`)).toBe('parking')
  })

  it('un site en construction, une page par defaut, ou presque rien', () => {
    expect(classify(`<h1>Site en construction</h1><p>Bientôt disponible</p> ${words(40)}`)).toBe('construction')
    expect(classify(`<title>Welcome to nginx!</title> ${words(40)}`)).toBe('construction')
    expect(classify('<p>Bonjour</p>')).toBe('construction')
  })

  it('un titre d attente compte quelle que soit la longueur de la page (OVH, Hostinger, LWS)', () => {
    expect(classify(`<title>Site en construction</title><p>${words(900)} ovhcloud</p>`)).toBe('construction')
    expect(classify(`<title>Parked Domain name on Hostinger DNS system</title><p>${words(400)}</p>`)).toBe('parking')
    expect(classify(`<title>Bravo ! Votre domaine exemple.fr a bien été créé avec LWS !</title><p>${words(400)}</p>`)).toBe('parking')
    expect(classify(`<title>exemple.fr est à vendre sur Bloom'up !</title><p>${words(400)}</p>`)).toBe('parking')
    expect(classify(`<title>exemple.fr est en vente</title><p>${words(400)}</p>`)).toBe('parking')
  })

  it('un titre qui n est que le domaine, ou un accueil d hebergeur, sur une page courte', () => {
    expect(classify(`<title>exemple.fr</title><p>${words(100)}</p>`)).toBe('construction')
    expect(classify(`<title>Bienvenue sur exemple.fr</title><p>${words(100)}</p>`)).toBe('construction')
    expect(classify(`<title>WordPress</title><p>${words(100)}</p>`)).toBe('construction')
  })

  it('une verification anti-robot cache le site : classe inconnue', () => {
    expect(classify('<title>Just a moment...</title>', { status: 403 })).toBeNull()
  })

  it('une entreprise de construction n est pas un site en construction', () => {
    expect(classify(`<title>Expert en construction de maisons</title>${viewport}${links}<p>${words(400)}</p>`)).toBe('correct')
  })

  it('une signature ne compte pas sur une vraie page longue', () => {
    expect(classify(`<title>Plomberie Dulac</title>${viewport}${links}<p>Notre nouvel atelier est en construction. ${words(400)}</p>`)).toBe('correct')
  })

  it('un site faible : peu de texte, peu de pages, pas mobile, pas https ou sans titre', () => {
    const correct = `<title>Dulac</title>${viewport}${links}<p>${words(400)}</p>`
    expect(classify(correct)).toBe('correct')
    expect(classify(`<title>Dulac</title>${viewport}${links}<p>${words(150)}</p>`)).toBe('faible')
    expect(classify(`<title>Dulac</title>${viewport}<a href="/a">a</a><p>${words(400)}</p>`)).toBe('faible')
    expect(classify(`<title>Dulac</title>${links}<p>${words(400)}</p>`)).toBe('faible')
    expect(classify(correct, { url: 'http://exemple.fr/' })).toBe('faible')
    expect(classify(`${viewport}${links}<p>${words(400)}</p>`)).toBe('faible')
  })
})

describe('hasSite — ce que la revue a J+30 et J+60 regarde de nouveau (QUAL-5)', () => {
  it('un site faible ou correct est un site ; rien, un parking, une page en construction ou un site illisible n en sont pas', () => {
    expect(SITE_CLASSES.filter(hasSite)).toEqual(['faible', 'correct'])
    expect(hasSite(null)).toBe(false)
  })
})

describe('ce que l audit regarde (P8)', () => {
  const facts = (title: string, text: string) =>
    homeFacts({ url: 'https://dulac.fr/', status: 200, contentType: 'text/html', body: `<title>${title}</title><a href="/a">a</a><p>${text}</p>` })
  const text = (count: number) => Array.from({ length: count }, (_, i) => `mot${i}`).join(' ')

  it('un site rempli est ouvert, meme avec un noindex oublie ; peu rempli et ferme a Google, il se prepare', () => {
    expect(siteState(facts('Dulac plomberie', text(400)), false)).toBe('open')
    expect(siteState(facts('Dulac plomberie', text(400)), true)).toBe('open')
    expect(siteState(facts('Dulac plomberie', text(200)), true)).toBe('hidden')
  })

  it('un site qui s annonce se cite dans ses mots, accents rendus (P10)', () => {
    const cases: Array<[title: string, text: string, said: string]> = [
      ['Dulac plomberie', `Notre site arrive TRES bientôt ${text(60)}`, 'arrive très bientôt'],
      ['Dulac - Bientot en ligne', '', 'bientôt en ligne'],
      ['Dulac', 'Site en construction', 'site en construction'],
    ]
    for (const [title, body, said] of cases) {
      expect(siteState(facts(title, body), false), said).toBe('announced')
      expect(announcement(facts(title, body)), said).toBe(said)
    }
  })

  it('une page que personne n a ecrite n annonce rien : ni ouverte, ni en preparation', () => {
    for (const [title, body] of [['Welcome to nginx!', 'If you see this page'], ['Site en maintenance', 'Merci de revenir'], ['Dulac', '']]) {
      expect(siteState(facts(title, body), false), title).toBeNull()
      expect(announcement(facts(title, body)), title).toBeNull()
    }
  })

  it('un vrai site qui dit une fois « en construction » reste ouvert, et ne s annonce pas', () => {
    const real = facts('Dulac, maisons', `Suivez nos maisons en construction ${text(400)}`)
    expect(siteState(real, false)).toBe('open')
    expect(announcement(real)).toBeNull()
  })

  it('un titre qui se limite au nom ne dit rien de plus', () => {
    for (const title of ['Atelier Dulac', 'Accueil - Atelier Dulac', 'ATELIERDULAC', 'Home | atelier-dulac.fr', '']) {
      expect(titleSaysMore(title, 'www.atelier-dulac.fr'), title).toBe(false)
    }
    for (const title of ['Atelier Dulac, menuisier à Troyes', 'Menuiserie sur mesure']) {
      expect(titleSaysMore(title, 'atelier-dulac.fr'), title).toBe(true)
    }
  })

  it('un numero affiche se touche, ou non ; sans numero, rien a en dire', () => {
    expect(phoneTappable('<p>Appelez le 03 25 00 00 00</p>')).toBe(false)
    expect(phoneTappable('<p>+33 (0)3.25.00.00.00</p>')).toBe(false)
    expect(phoneTappable('<a href="tel:+33325000000">03 25 00 00 00</a>')).toBe(true)
    expect(phoneTappable('<p>SIRET 912 345 675 00012, commande 20260325000000</p>')).toBeNull()
  })
})

describe('comment Google Maps reconnaitrait le site (P9a)', () => {
  it('ses telephones, affiches ou en lien, en dix chiffres et une fois chacun', () => {
    const html = '<a href="tel:+33612345678">Appeler</a> <p>06 12 34 56 78 ou +33 (0)2 98 00 00 00</p><p>SIREN 912 345 675</p>'
    expect(findPhones(html)).toEqual(['0612345678', '0298000000'])
    expect(findPhones('<p>Sans numéro</p>')).toEqual([])
  })

  it('une page sur un reseau social n est pas un site a soi', () => {
    expect(isSocialPage('fr-fr.facebook.com')).toBe(true)
    expect(isSocialPage('plombier-facebook.com')).toBe(false)
  })
})
