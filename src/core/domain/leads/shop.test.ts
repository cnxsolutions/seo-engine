import { describe, expect, it } from 'vitest'
import { formsOf, isComparable, isFrench, listedKind, preciserSearch, productsOnSite, readHolders, rivalOf, searchReserve, shopName, sortShop, variantsOf, type PageHolder } from './shop'

const SITE = 'Peintures du Lac — la laque satinée et la laque brillante pour vos meubles. Des peintures personnalisées, livrées chez vous. Notre château.'

describe('ce que la boutique vend (B1)', () => {
  it('garde les produits dont chaque mot est sur le site, au pluriel comme au singulier', () => {
    expect(productsOnSite(['Laque satinée', 'peinture personnalisée', 'laque pour meuble'], SITE)).toEqual(['laque satinée', 'peinture personnalisée', 'laque pour meuble'])
  })

  it.each([
    ['un mot absent du site', 'laque marine'],
    ['un mot qui commence seulement pareil', 'laque chat'],
    ['un mot seul', 'laque'],
    ['une phrase', 'la laque satinée et brillante livrée meubles'],
    ['autre chose que des mots', 'laque satinée"><script>'],
    ['un operateur de recherche', 'site:laque satinée'],
  ])('refuse %s', (_what, product) => {
    expect(productsOnSite([product], SITE)).toEqual([])
  })

  it('un produit ecrit deux fois compte une fois, trois au plus', () => {
    expect(productsOnSite(['laque satinée', 'laques satinées'], SITE)).toEqual(['laque satinée'])
    expect(productsOnSite(['laque satinée', 'laque brillante', 'peinture personnalisée', 'laque meuble'], SITE)).toHaveLength(3)
  })
})

describe('les boutiques qu on ne cherche pas (B8)', () => {
  const read = { products: ['laque satinée'], selling: 'open' as const }
  it('precommande, vente aux revendeurs, site en anglais, produit illisible', () => {
    expect(sortShop(read, SITE)).toEqual({ outcome: 'waiting', products: ['laque satinée'] })
    expect(sortShop({ ...read, selling: null }, SITE).outcome).toBe('waiting')
    expect(sortShop({ ...read, selling: 'preorder' }, SITE).outcome).toBe('preorder')
    expect(sortShop({ ...read, selling: 'resellers' }, SITE).outcome).toBe('wholesale')
    expect(sortShop({ ...read, products: ['robe de mariée'] }, SITE)).toEqual({ outcome: 'no_product', products: [] })
    expect(sortShop({ ...read, products: ['satin paint'] }, 'Satin paint for your home. Add to cart and we ship it with care to you.').outcome).toBe('foreign')
  })

  it('un theme reste en anglais ne fait pas un site anglais ; un texte trop court passe pour francais', () => {
    expect(isFrench('Add to cart. La laque pour vos meubles, livrée chez vous avec une notice.')).toBe(true)
    expect(isFrench('Laque')).toBe(true)
  })
})

describe('ce que les gens tapent', () => {
  it('le produit, puis sans ses derniers mots, jamais sous deux mots', () => {
    expect(formsOf('laque satinée blanche mate')).toEqual(['laque satinée blanche mate', 'laque satinée blanche', 'laque satinée'])
    expect(formsOf('laque satinée pour meuble')).toEqual(['laque satinée pour meuble', 'laque satinée'])
    expect(formsOf('laque de bateau')).toEqual(['laque de bateau'])
    expect(formsOf('jeu soirée entre copines')).toEqual(['jeu soirée entre copines', 'jeu soirée'])
  })

  it('une variante porte tous les mots du produit, et au moins un de plus', () => {
    expect(variantsOf('laque satinée', ['laque satinée', 'laque satinée blanche', 'laques satinées bois', 'peinture satinée'])).toEqual(['laque satinée blanche', 'laques satinées bois'])
  })

  it('une recherche plus precise est aussi sur le site (B4)', () => {
    expect(preciserSearch(['laque satinée voiture', 'laque satinée meuble'], SITE)).toBe('laque satinée meuble')
    expect(preciserSearch(['laque satinée voiture'], SITE)).toBeNull()
  })
})

const holder = (host: string, kind: PageHolder['kind'], rank = 1): PageHolder => ({ rank, host, url: `https://${host}/laque`, kind })

describe('qui tient la premiere page (B2, B3)', () => {
  it.each([
    ['www.amazon.fr', 'big'], ['amazon.co.uk', 'big'], ['fr.shopping.rakuten.com', 'big'], ['www.leroymerlin.fr', 'big'], ['www.idealo.fr', 'big'],
    ['www.ikea.com', 'big'], ['www.dyson.fr', 'maker'], ['www.youtube.com', 'media'], ['fr.wikipedia.org', 'media'], ['www.pagesjaunes.fr', 'media'], ['peintures-du-lac.test', null],
  ])('%s se connait d avance : %s', (host, kind) => {
    expect(listedKind(host)).toBe(kind)
  })

  it('une grande enseigne de la liste n est jamais le concurrent, quoi qu en dise le modele', () => {
    expect(rivalOf([holder('amazon.fr', 'specialist'), holder('castorama.fr', 'specialist'), holder('couleurs.test', 'specialist', 3)])).toMatchObject({ host: 'couleurs.test', rank: 3 })
    expect(rivalOf([holder('amazon.fr', 'specialist')])).toBeNull()
  })

  it('le concurrent est la premiere boutique specialisee, un site illisible se saute', () => {
    expect(rivalOf([holder('ferme.test', null), holder('marque.test', 'maker'), holder('tout.test', 'generalist'), holder('couleurs.test', 'specialist', 4)])?.host).toBe('couleurs.test')
    expect(rivalOf([holder('ferme.test', null), holder('guide.test', 'media')])).toBeNull()
  })

  it('la boutique se reconnait a son adresse, jamais a un mot dans celle d une autre', () => {
    const results = ['https://autre.test/peintures-du-lac', 'https://www.peintures-du-lac.test/a', 'https://autre.test/b', 'https://peintures-du-lac.test/c']
      .map((url, index) => ({ position: index + 1, url }))
    expect(readHolders(results, ['peintures-du-lac.test'])).toEqual({ rank: 2, others: [{ rank: 1, host: 'autre.test', url: 'https://autre.test/peintures-du-lac', kind: null }] })
    expect(readHolders(results.slice(0, 1), ['peintures-du-lac.test']).rank).toBeNull()
  })

  it('une boutique qui n ecrit aucun mot du produit n en est pas specialiste', () => {
    expect(isComparable('bijoux.test', 'Bijoux et montres pour homme', 'laque satinée')).toBe(false)
    expect(isComparable('couleurs.test', 'Toutes nos laques', 'laque satinée')).toBe(true)
  })

  it('ni une boutique d un autre pays', () => {
    expect(isComparable('farben.de', 'Toutes nos laques pour vous', 'laque satinée')).toBe(false)
    expect(isComparable('farben.shop', 'Laque Farben Lack Pinsel Rollen kaufen', 'laque satinée')).toBe(false)
    // Un .fr dont l'accueil n'est qu'une liste de produits reste une boutique francaise.
    expect(isComparable('couleurs.fr', 'Laque blanche Laque noire Panier Compte', 'laque satinée')).toBe(true)
  })
})

describe('les recherches gardees pour les pages des clients (B7)', () => {
  it('la reserve d un mois entier, au prorata des jours qui restent', () => {
    expect(searchReserve('2027-01-30', '2026-12-31')).toBe(100)
    expect(searchReserve('2027-01-09', '2026-12-31')).toBe(30)
    expect(searchReserve('2026-12-31', '2026-12-31')).toBe(4)
    expect(searchReserve('2027-03-30', '2026-12-31')).toBe(100)
  })

  it('une date inconnue, passee ou illisible la garde entiere', () => {
    for (const date of [null, '2026-12-30', 'bientôt']) expect(searchReserve(date, '2026-12-31')).toBe(100)
  })
})

describe('shopName — comment une boutique signe', () => {
  it.each([
    ['atelier-des-laques.example', 'Laques et vernis | Atelier des Laques - Livraison 48 h', 'Atelier des Laques'],
    ['couleursdulac.example', 'Peinture en ligne - CouleursDuLac', 'CouleursDuLac'],
    ['eclat.example', 'Peinture à l’ancienne · Éclat', 'Éclat'],
    // Écrit avec son extension : une messagerie en ferait un lien.
    ['rvb-couleurs.example', 'RVB-Couleurs.example - Laques', 'RVB-Couleurs'],
    ['toutes-les-laques.example', 'La référence de la laque', 'Toutes Les Laques'],
    ['boutique.laques.example', '', 'Laques'],
  ])('%s', (host, title, name) => expect(shopName(host, title)).toBe(name))

  it('le nom d une personne ne se montre pas (A8)', () => {
    expect(shopName('marie-exemple.test', 'Laques de Marie Exemple')).toBeNull()
  })
})
