// ─────────────────────────────────────────────────────────────────────────────
// La liste de Google Maps : structure relevee le 26/12/2026, sans les classes ni
// les images. Noms et numeros inventes.
// ─────────────────────────────────────────────────────────────────────────────
// @vitest-environment jsdom

import { expect, it } from 'vitest'
import { collectOpenPlace, collectResults } from './maps-dom.ts'

const feed = (html: string) => {
  const found = new DOMParser().parseFromString(`<div role="feed">${html}</div>`, 'text/html').querySelector('[role="feed"]')
  if (!found) throw new Error('expected a feed')
  return found
}
const result = (name: string, before = '') =>
  `<div><div role="article" aria-label="${name}">${before}<a aria-label="${name}" href="https://www.google.com/maps/place/${name}/data=!1s0x1:0x2"></a><div><span>${name}</span><span>4,8</span></div><a href="https://site.test/">Site Web</a></div></div>`

it('un resultat par etablissement, dans l’ordre, sans les titres ni les separateurs', () => {
  const rows = collectResults(feed(`<div>Résultats</div>${result('Alpha')}<div></div>${result('Beta')}<div>Vous êtes arrivé à la fin de la liste.</div>`))
  expect(rows).toMatchObject([
    { name: 'Alpha', href: 'https://www.google.com/maps/place/Alpha/data=!1s0x1:0x2', sponsored: false },
    { name: 'Beta', href: 'https://www.google.com/maps/place/Beta/data=!1s0x1:0x2', sponsored: false },
  ])
  expect(rows).toHaveLength(2)
})

it('ce que la carte dit de l’etablissement : ses etoiles, son site, son telephone (P9a)', () => {
  const card = `<div><a aria-label="Alpha" href="https://www.google.com/maps/place/Alpha/data=!1s0x1:0x2"></a>
    <span role="img" aria-label="4,9 étoiles 38 avis"><span>4,9</span><span>(38)</span></span><span>Plombier</span><span>06 12 34 56 78</span>
    <a data-value="Site Web" href="https://alpha.test/"><div>Site Web</div></a></div>`
  expect(collectResults(feed(card))[0]).toMatchObject({ stars: '4,9 étoiles 38 avis', website: 'https://alpha.test/', text: expect.stringContaining('06 12 34 56 78') })
  expect(collectResults(feed(result('Beta')))[0]).toMatchObject({ stars: null, website: null })
})

it('la fiche que Maps ouvre seule dit la meme chose', () => {
  const page = new DOMParser().parseFromString(`<div role="main"><h1>Alpha</h1><span role="img" aria-label="5,0 étoiles "></span>
    <a data-item-id="authority" href="https://alpha.test/"></a><button data-item-id="phone:tel:0612345678" aria-label="Numéro de téléphone: 06 12 34 56 78 "></button></div>`, 'text/html')
  expect(collectOpenPlace(page.body)).toEqual({ stars: '5,0 étoiles ', website: 'https://alpha.test/', text: 'Numéro de téléphone: 06 12 34 56 78 ' })
})

it('une publicite se reconnait a son etiquette, jamais au nom de l’entreprise', () => {
  const rows = collectResults(feed(`${result('Alpha', '<h1><span></span><span>Sponsorisé</span></h1>')}${result('Beta', '<span aria-label="Sponsorisé"></span>')}${result('Annonces Sponsorisées de Troyes')}`))
  expect(rows.map(({ sponsored }) => sponsored)).toEqual([true, true, false])
})
