// ─────────────────────────────────────────────────────────────────────────────
// Ce que la page tient, sorti en texte : structure relevée le 26/12/2026, sans
// les classes ni les images. Noms, textes et numéros changés.
// ─────────────────────────────────────────────────────────────────────────────
// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { collectReviews, collectRows } from './profile-dom.ts'

const body = (html: string) => new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body

const row = (name: string, status: string, button = 'Voir la fiche') => `
  <tr data-ulid="1"><td><div role="checkbox"></div></td><td><span>00636</span></td>
    <td><a href="https://business.google.com/n/1000000000000000011/profile?hl=fr&amp;fid=2000000000000000022"><span>${name}</span><span>1 rue Test, 10000 Troyes, France</span></a></td>
    <td><span><span>${status}</span></span></td>
    <td><a href="https://business.google.com/n/1000000000000000011/profile?hl=fr&amp;fid=2000000000000000022" aria-label="${button}"></a><span>${button}</span></td></tr>`

const review = ({ key = 'Ci9D', stars = 5, when = 'Il y a 2 jours', text = '<div>Super accueil</div>', button = 'Répondre' }) => `
  <div><article aria-label="Examiner"><div><a href="https://www.google.com/maps/contrib/1/reviews?hl=fr">Camille T.<i aria-hidden="true">open_in_new</i></a><div>1 avis • 0 photo</div></div>
    <div data-listing-id="1" data-review-id="${key}"><button aria-label="Signaler un avis"></button></div>
    <span><div><span role="img" aria-label="${stars} étoile(s) sur 5"><i>star</i></span> <span> ${when}</span> <span>Nouveau</span></div><span></span>${text}</span><div></div><div>Visité en décembre</div></article>
    <div><button><span>${button}</span></button></div></div>`

describe('la liste des fiches', () => {
  it('une ligne par fiche, jamais l’en-tête ni le second lien', () => {
    const page = body(`<table><tr><th>Entreprise</th></tr>${row('Menuiserie Test', 'Validé')}${row('Toiture Test', 'Validation requise', 'Valider')}</table>`)
    expect(collectRows(page).map(({ name, address, status }) => ({ name, address, status }))).toEqual([
      { name: 'Menuiserie Test', address: '1 rue Test, 10000 Troyes, France', status: 'Validé' },
      { name: 'Toiture Test', address: '1 rue Test, 10000 Troyes, France', status: 'Validation requise' },
    ])
  })
})

describe('les avis', () => {
  it('l’auteur, la note, la date et le texte, sans les icônes ni « Visité en »', () => {
    expect(collectReviews(body(review({})))).toEqual([
      { key: 'Ci9D', author: 'Camille T.', stars: '5 étoile(s) sur 5', when: ' Il y a 2 jours Nouveau', text: 'Super accueil', canReply: true },
    ])
  })

  it('un long avis se lit entier, une seule fois, sans les questions de Google', () => {
    const text = `<div><div aria-expanded="false"><div>Lieu accueillant !<br>Prix <a role="button" href="#">Voir l'avis complet</a></div>
      <div style="display: none;">Lieu accueillant !<br>Prix abordable<div><div role="heading">Ambiance</div><div>Moderne</div></div></div></div></div>`
    expect(collectReviews(body(review({ text })))[0].text).toBe('Lieu accueillant ! Prix abordable')
  })

  it('une réponse déjà donnée : l’écran ne propose plus de répondre', () => {
    expect(collectReviews(body(review({ button: 'Modifier' })))[0].canReply).toBe(false)
  })

  it('un avis sans texte, et un bloc sans numéro', () => {
    expect(collectReviews(body(review({ text: '' })))[0].text).toBe('')
    expect(collectReviews(body('<article><span role="img" aria-label="5 étoile(s) sur 5"></span></article>'))).toEqual([])
  })
})
