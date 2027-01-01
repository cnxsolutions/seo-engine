import { describe, expect, it } from 'vitest'
import { isPageOf, shelfOf, type ShopAddresses } from './shelf'

const PRODUCT = 'laque satinée'
const ON = (path: string) => `https://couleurs.example${path}`
/** A shop whose sitemap lists these paths, a few products included. */
const shop = (paths: string[], more: Partial<ShopAddresses> = {}): ShopAddresses => ({
  listed: ['/', '/products/vernis-mat', '/products/pinceau-plat', ...paths].map(ON), links: [], title: 'Couleurs, la boutique', ...more,
})

describe('isPageOf — une page pour ce produit (B9)', () => {
  it.each([
    '/collections/laque-satinee', '/categorie-produit/laques-satinees/', '/blog/choisir-sa-laque-satinee-pour-une-porte',
    '/products/laque-satinee', '/products/laque-satinee-blanche', '/12-laque-satinee.html', '/peintures/laque/satinee',
    '/collections/laque-satin%C3%A9e',
  ])('%s', (path) => expect(isPageOf(ON(path), PRODUCT)).toBe(true))

  it.each([
    ['une fiche parmi d autres', '/products/pot-3-l-laque-satinee-bleu-nuit-interieur'],
    ['un autre produit', '/collections/laque-mate'],
    ['l accueil', '/'],
  ])('non : %s', (_what, path) => expect(isPageOf(ON(path), PRODUCT)).toBe(false))

  it('le nom du site ne compte pas : ce n est pas une page', () => {
    expect(isPageOf('https://laque-satinee.example/products/vernis', PRODUCT)).toBe(false)
  })
})

describe('shelfOf — ce qu une boutique a en ligne', () => {
  it('compte chaque produit une fois, quel que soit son chemin', () => {
    const { products } = shelfOf(shop(['/collections/vernis/products/vernis-mat', '/en/products/vernis-mat', '/product-page/rouleau', '/40-bache.html', '/pages/contact']), PRODUCT)
    expect(products).toBe(4)
  })

  it('« boutique/… » est aussi souvent une categorie : pas un produit', () => {
    expect(shelfOf({ listed: [ON('/boutique/vernis'), ON('/boutique/laques')], links: [], title: '' }, PRODUCT).products).toBeNull()
  })

  it('dit qu une page existe : au plan du site, dans un lien de l accueil, ou par le titre de l accueil', () => {
    expect(shelfOf(shop(['/collections/laque-satinee']), PRODUCT).page).toBe(true)
    expect(shelfOf(shop([], { links: [{ url: ON('/collections/c12'), label: 'Nos laques satinées' }] }), PRODUCT).page).toBe(true)
    expect(shelfOf(shop([], { title: 'Laque satinée en ligne' }), PRODUCT).page).toBe(true)
  })

  it('« pas de page » se prouve : un plan lu en entier, des produits, et rien d approchant', () => {
    expect(shelfOf(shop([]), PRODUCT)).toEqual({ products: 2, page: false })
    // Un lien vers une fiche n'est pas une page.
    expect(shelfOf(shop([], { links: [{ url: ON('/products/pot-3-l-bleu-nuit'), label: 'Pot 3 L laque satinée' }] }), PRODUCT).page).toBe(false)
  })

  it('dans le doute, on ne sait pas', () => {
    expect(shelfOf(shop([], { listed: null }), PRODUCT)).toEqual({ products: null, page: null })
    expect(shelfOf(shop([], { listed: [ON('/'), ON('/contact')] }), PRODUCT)).toEqual({ products: null, page: null })
    expect(shelfOf(shop(['/collections/laque-glycerophtalique']), 'laque glycéro').page).toBeNull()
  })

  it('une page a un mot pres : son patron dirait « j en ai deja une »', () => {
    expect(shelfOf(shop(['/collections/laque-satinee']), 'laque satinée blanche').page).toBeNull()
    expect(shelfOf(shop(['/collections/laque-blanche']), 'laque satinée blanche').page).toBeNull()
    // Une fiche parmi d'autres ne compte pas plus qu'avant, ni un seul mot sur trois.
    expect(shelfOf(shop(['/products/pot-3-l-laque-satinee-bleu-nuit-interieur', '/collections/laque-mate']), 'laque satinée blanche').page).toBe(false)
    // De deux mots, un seul ne dit rien.
    expect(shelfOf(shop(['/collections/laque-mate']), PRODUCT).page).toBe(false)
  })
})
