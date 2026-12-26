// ─────────────────────────────────────────────────────────────────────────────
// La liste de Google Maps : structure relevee le 26/12/2026, sans les classes ni
// les images. Noms et numeros inventes.
// ─────────────────────────────────────────────────────────────────────────────
// @vitest-environment jsdom

import { expect, it } from 'vitest'
import { collectResults } from './maps-dom.ts'

const feed = (html: string) => {
  const found = new DOMParser().parseFromString(`<div role="feed">${html}</div>`, 'text/html').querySelector('[role="feed"]')
  if (!found) throw new Error('expected a feed')
  return found
}
const result = (name: string, before = '') =>
  `<div><div role="article" aria-label="${name}">${before}<a aria-label="${name}" href="https://www.google.com/maps/place/${name}/data=!1s0x1:0x2"></a><div><span>${name}</span><span>4,8</span></div><a href="https://site.test/">Site Web</a></div></div>`

it('un resultat par etablissement, dans l’ordre, sans les titres ni les separateurs', () => {
  const rows = collectResults(feed(`<div>Résultats</div>${result('Alpha')}<div></div>${result('Beta')}<div>Vous êtes arrivé à la fin de la liste.</div>`))
  expect(rows).toEqual([
    { name: 'Alpha', href: 'https://www.google.com/maps/place/Alpha/data=!1s0x1:0x2', sponsored: false },
    { name: 'Beta', href: 'https://www.google.com/maps/place/Beta/data=!1s0x1:0x2', sponsored: false },
  ])
})

it('une publicite se reconnait a son etiquette, jamais au nom de l’entreprise', () => {
  const rows = collectResults(feed(`${result('Alpha', '<h1><span></span><span>Sponsorisé</span></h1>')}${result('Beta', '<span aria-label="Sponsorisé"></span>')}${result('Annonces Sponsorisées de Troyes')}`))
  expect(rows.map(({ sponsored }) => sponsored)).toEqual([true, true, false])
})
