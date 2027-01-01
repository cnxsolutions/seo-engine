import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { LeadStanding as Standing, ShopPage } from '@/lib/leads/standing-store'
import { LeadStanding } from './LeadStanding'

const RIVAL = { rank: 3, host: 'couleurs.test', url: 'https://couleurs.test/laque', kind: 'specialist' as const }
const PAGE: ShopPage = {
  known: true, ai: 'cites', rival: RIVAL,
  holders: [{ rank: 1, host: 'amazon.fr', url: 'https://www.amazon.fr/laque', kind: 'big' }, { rank: 2, host: 'ferme.test', url: 'https://ferme.test/', kind: null }, RIVAL],
}
const SHOP: Standing = {
  outcome: 'unlisted', audience: 'shop', trade: null, town: null, products: ['laque satinée'], query: 'laque satinée', searchKey: 'laque satinee', rank: null, resultsRead: 9,
  own: null, competitor: null, leaders: [], google: PAGE, readOn: '2026-12-31',
}
const render = (overrides: Partial<Standing> = {}, note: string | null = null) => renderToStaticMarkup(createElement(LeadStanding, { standing: { ...SHOP, ...overrides }, note }))

describe('LeadStanding — une boutique se cherche sur Google, pas sur Maps (P9f)', () => {
  it('dit le produit cherche, sa place, qui tient la page et le concurrent comparable', () => {
    const html = render()
    expect(html).toContain('Sur Google, « laque satinée »')
    expect(html).toContain('Pas sur la première page de Google')
    expect(html).toContain('Concurrent comparable (3e)')
    expect(html).toContain('Qui tient la première page (3)')
    expect(html).toContain('grande enseigne ou place de marché')
    expect(html).toContain('site illisible')
    expect(html).toContain('La réponse de l’IA de Google renvoie vers ce concurrent')
    expect(html).toContain('href="https://www.google.fr/search?q=laque%20satin%C3%A9e&amp;hl=fr&amp;gl=fr"')
    expect(html).not.toMatch(/Maps|absent/i)
  })

  it('« Google ne montre aucune page » ne se dit que si Google l a dit (B6)', () => {
    const said = 'Google ne montre aucune page de son site'
    expect(render({ google: { ...PAGE, known: false } })).toContain(said)
    expect(render({ google: { ...PAGE, known: null } })).not.toContain(said)
    expect(render()).not.toContain(said)
  })

  it('sur la premiere page, son rang ; sans concurrent, il se dit', () => {
    expect(render({ outcome: 'listed', rank: 5 })).toContain('5e sur la première page de Google')
    const alone = render({ google: { ...PAGE, rival: null, ai: 'silent' } })
    expect(alone).toContain('Aucune boutique spécialisée comparable')
    expect(alone).not.toContain('IA de Google')
  })

  it('non cherchee : la raison et ce qu elle vend, aucun lien vers une recherche', () => {
    const html = render({ outcome: 'preorder', query: null, google: null })
    expect(html).toContain('Rien ne s’achète encore sur son site')
    expect(html).toContain('Ce qu’elle vend : laque satinée')
    expect(html).not.toContain('google.fr/search')
  })

  it('en attente : seulement quand elle sera cherchee', () => {
    expect(render({ outcome: 'waiting', query: null, google: null }, 'Cherchée demain à 6 h.')).toBe('<div class="lead-standing"><p class="meta">Cherchée demain à 6 h.</p></div>')
  })
})
