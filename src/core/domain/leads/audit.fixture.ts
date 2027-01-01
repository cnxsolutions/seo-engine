// Read by the tests of the e-mail, of the page and of the queue: a prospect nobody
// finds on Google Maps, beside a first one with more reviews and more pages; and an
// online shop out of Google's first page, beside one with a page for its product.

import type { AuditFindings, ReadPlace, ReadShop } from './audit'

const ALPHA = { rank: 1, name: 'Alpha', website: 'https://alpha.example/', rating: 4.9, reviews: 130 }

export const ABSENT_PLACE: ReadPlace = {
  query: 'plombier Troyes', outcome: 'absent', rank: null, resultsRead: 57, readOn: '2026-12-19', own: null, leaders: [ALPHA], competitor: ALPHA,
}

const test = (mainContentMs: number) => ({ speed: 70, accessibility: 90, quality: 90, seo: 90, mainContentMs })

export const BEHIND: AuditFindings = { place: ABSENT_PLACE, shop: null, demand: { low: 100, high: 1_000, readOn: '2026-12-19' }, rivalPages: 55, rivalTest: test(7_700), test: test(2_400) }

const ATELIER = { rank: 2, host: 'atelier-des-laques.example', url: 'https://atelier-des-laques.example/collections/laque-satinee' }

export const UNLISTED_SHOP: ReadShop = {
  query: 'laque satinée', rank: null, readOn: '2026-12-19', known: true, ai: 'cites',
  holders: [
    { rank: 1, host: 'leroymerlin.fr', url: 'https://www.leroymerlin.fr/laque-satinee/', kind: 'big' },
    { ...ATELIER, kind: 'specialist' },
    { rank: 3, host: 'marie-exemple.test', url: 'https://marie-exemple.test/laque-satinee', kind: 'specialist' },
    { rank: 4, host: 'forum-du-bois.example', url: 'https://forum-du-bois.example/laques', kind: 'media' },
  ],
  shelf: { products: 21, page: false },
  rival: { ...ATELIER, title: 'Laques et vernis | Atelier des Laques - Livraison 48 h', products: 4_465 },
}

export const SHOP_BEHIND: AuditFindings = { place: null, shop: UNLISTED_SHOP, demand: { low: 1_000, high: 10_000, readOn: '2026-12-19' }, rivalPages: 4_907, rivalTest: test(5_300), test: test(6_500) }
