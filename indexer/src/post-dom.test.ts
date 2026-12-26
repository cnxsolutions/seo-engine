// ─────────────────────────────────────────────────────────────────────────────
// La liste des posts : structure relevée le 26/12/2026, sans les classes ni les
// images. Textes et numéros inventés.
// ─────────────────────────────────────────────────────────────────────────────
// @vitest-environment jsdom

import { expect, it } from 'vitest'
import { collectPosts } from './post-dom.ts'

const body = (html: string) => new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body
const NAME = 'accounts/-/locations/1/localPosts/1000000000000000011'
const post = (text: string, more = '') =>
  `<div data-post-name="${NAME}"><span></span><div tabindex="0"><div><div></div><div><div>${text}</div><div>Appeler</div>${more}</div></div></div></div>
   <ul><li role="menuitem" data-post-name="${NAME}"><span><span>Modifier</span></span></li><li role="menuitem" data-post-name="${NAME}"><span><span>Supprimer</span></span></li></ul>`

it('le texte entier, ses paragraphes gardés, une fois par post', () => {
  expect(collectPosts(body(post('Un chauffe-eau en panne ?\n\nOn passe le jour même, sept jours sur sept.')))).toEqual([
    { name: NAME, text: 'Un chauffe-eau en panne ?\n\nOn passe le jour même, sept jours sur sept.', around: 'Appeler' },
  ])
})

it('des retours à la ligne et un lien au milieu du texte', () => {
  expect(collectPosts(body(post('Un chauffe-eau en panne ?<br>Voyez <a href="https://exemple.test">exemple.test</a> pour nous joindre.')))[0].text).toBe('Un chauffe-eau en panne ?\nVoyez exemple.test pour nous joindre.')
})

it('ce que Google en dit reste à côté du texte', () => {
  expect(collectPosts(body(post('Un chauffe-eau en panne ? On passe le jour même.', '<div>En attente</div>')))[0].around).toBe('Appeler\nEn attente')
})
