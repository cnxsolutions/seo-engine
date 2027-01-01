import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { LeadStanding as Standing } from '@/lib/leads/standing-store'
import { LeadStanding } from './LeadStanding'

const STANDING: Standing = {
  outcome: 'unranked', audience: 'local', products: [], google: null, trade: 'plombier', town: 'Brest', query: 'plombier Brest', searchKey: 'plombier brest', rank: null, resultsRead: 57,
  own: { name: 'Plomberie du Lac', rating: null, reviews: 0, website: 'https://plomberie-du-lac.fr/' },
  competitor: { name: 'Alpha Plomberie', rating: 4.9, reviews: 38, website: 'https://alpha.test/', rank: 2 },
  leaders: [],
  readOn: '2026-12-29',
}
const render = (overrides: Partial<Standing> | null = {}) => renderToStaticMarkup(createElement(LeadStanding, { standing: overrides && { ...STANDING, ...overrides }, note: 'Sa place sera lue demain à 13 h 20.' }))

describe('LeadStanding — la place d un prospect et son premier concurrent (P9a)', () => {
  it('dit la recherche, ce qui a ete lu, sa fiche et le concurrent, avec les liens pour verifier', () => {
    const html = render()
    expect(html).toContain('« plombier Brest »')
    expect(html).toContain('pas dans les 57 résultats lus')
    expect(html).toContain('Plomberie du Lac, aucun avis')
    expect(html).toContain('Premier concurrent (2e) : Alpha Plomberie, 4,9 sur 5, 38 avis')
    expect(html).toContain('href="https://alpha.test/"')
    expect(html).toContain('href="https://www.google.com/maps/search/plombier%20Brest?hl=fr"')
  })

  it('un nombre d avis que Google cache n est pas « aucun avis »', () => {
    const html = render({ outcome: 'ranked', rank: 5, own: null, competitor: { ...STANDING.competitor!, reviews: null } })
    expect(html).toContain('5e sur 57 résultats lus')
    expect(html).toContain('nombre d’avis non affiché par Google')
    expect(html).not.toContain('aucun avis')
  })

  it('sans recherche, aucun concurrent n est annonce manquant', () => {
    const html = render({ outcome: 'agency', query: null, resultsRead: 0, own: null, competitor: null })
    expect(html).toContain('à écarter')
    expect(html).not.toContain('Aucun concurrent')
    expect(html).not.toContain('google.com/maps')
    expect(render(null)).toContain('sera lue demain à 13 h 20')
  })

  it('le nom d un inconnu reste du texte (R13)', () => {
    const html = render({ competitor: { ...STANDING.competitor!, name: '<img src=x onerror=alert(1)>' } })
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img src=x')
  })
})
