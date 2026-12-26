// ─────────────────────────────────────────────────────────────────────────────
// Les écrans d'une fiche Google, lus : libellés relevés le 26/12/2026 (essai F0),
// noms et chiffres changés. Le dépôt est public.
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it } from 'vitest'
import { isListing, readDay, readEngagement, readHeadFigure, readListRow, readNumber, readOverview, readReview, readSearches, readStars } from './profile-screen.ts'

const TODAY = '2026-12-26'
const lines = (...text: string[]) => text.join('\n')

describe('les nombres', () => {
  it.each([
    ['7\u202f335', 7335, false], ['7,335', 7335, false], ['1\u00a0234\u00a0567', 1234567, false], ['0', 0, false],
    ['3 k', 3000, true], ['2,4\u00a0k', 2400, true], ['3K', 3000, true], ['1.2M', 1_200_000, true],
  ])('%s', (text, value, rounded) => expect(readNumber(text)).toEqual({ value, rounded }))

  it.each(['', '—', '4,5', 'Vues', '17,3 %', '<15'])('« %s » n’est pas un compte', (text) => expect(readNumber(text)).toBeNull())

  it('les étoiles, dans les deux langues', () => {
    expect(readStars('4.5\u00a0étoile(s) sur\u00a05')).toBe(4.5)
    expect(readStars('3 out of 5 stars')).toBe(3)
    expect(readStars('Signaler un avis')).toBeNull()
    expect(readStars(null)).toBeNull()
  })
})

describe('le jour d’un avis', () => {
  it.each([
    ['Il y a 2 jours Nouveau', '2026-12-24'], ['Il y a 5 semaines', '2026-11-21'], ['il y a un mois', '2026-11-26'], ['Il y a 3 heures', TODAY],
    ['Hier', '2026-12-25'], ['2 days ago NEW', '2026-12-24'], ['a week ago', '2026-12-19'],
    ['20 déc. 2025', '2025-12-20'], ['1 avr. 2025', '2025-04-01'], ['25 août 2025', '2025-08-25'], ['23 juin 2025', '2025-06-23'], ['24 juil. 2025', '2025-07-24'], ['Dec 6, 2025', '2025-12-06'],
  ])('%s', (text, day) => expect(readDay(text, TODAY)).toBe(day))

  it('ne devine rien', () => {
    expect(readDay('Nouveau', TODAY)).toBeNull()
    expect(readDay(null, TODAY)).toBeNull()
  })
})

describe('la liste des fiches', () => {
  const row = { href: 'https://business.google.com/n/1000000000000000011/profile?hl=fr&fid=2000000000000000022', name: 'Menuiserie Test', address: '1 rue Test, 10000 Troyes, France', status: 'Validé' }

  it('retient ses deux numéros, son adresse et son état', () => {
    expect(readListRow(row)).toEqual({ listing: '1000000000000000011', feature: '2000000000000000022', name: 'Menuiserie Test', address: '1 rue Test, 10000 Troyes, France', verified: true })
    expect(readListRow({ ...row, status: 'Validation requise' })?.verified).toBe(false)
    expect(readListRow({ ...row, status: 'Verification required' })?.verified).toBe(false)
  })

  it('ignore une ligne sans numéro ou sans nom', () => {
    expect(readListRow({ ...row, href: 'https://business.google.com/n/1/photos/add' })).toBeNull()
    expect(readListRow({ ...row, name: '  ' })).toBeNull()
  })

  it('un numéro de fiche n’est que des chiffres', () => {
    expect(isListing('1000000000000000011')).toBe(true)
    for (const wrong of ['../../etc', '12', '', 1000000000000000, '1000000000000000011?x=1']) expect(isListing(wrong)).toBe(false)
  })
})

describe('un avis', () => {
  const block = { key: 'Ci9D', author: ' Camille T. ', stars: '2 étoile(s) sur 5', when: 'Il y a 3 jours Nouveau', text: ' Trop  long. ', canReply: true }

  it('se lit entier', () => {
    expect(readReview(block, TODAY)).toEqual({ key: 'Ci9D', author: 'Camille T.', rating: 2, text: 'Trop long.', reviewedOn: '2026-12-23', replied: false })
    expect(readReview({ ...block, text: '', canReply: false }, TODAY)).toMatchObject({ text: null, replied: true })
  })

  it('sans note lisible, il n’est pas lu : il ne compte pas pour zéro étoile', () => {
    expect(readReview({ ...block, stars: 'Étoiles' }, TODAY)).toBeNull()
  })
})

const OVERVIEW_FR = lines(
  'Performances', 'more_vert', 'Période', 'event', 'juil. 2026 – déc. 2026', 'arrow_drop_down', 'arrow_drop_up', "Vue d'ensemble", 'Engagements', 'Avis', 'Tendances de recherche', 'Audience',
  'leaderboard', 'Engagements', 'chevron_right', 'Vues', '7\u202f335', 'trending_up', '1,6\u00a0%', 'Interactions', '3\u202f388', 'trending_down', '17,3\u00a0%', 'Avis', 'chevron_right', 'Note des avis Google', '4,5', 'Avis', '86',
)
const OVERVIEW_EN = lines(
  'Performance', 'more_vert', 'Time period', 'event', 'Jul 2026–Dec 2026', 'Overview', 'Engagement', 'Reviews', 'Search trends', 'Audience',
  'leaderboard', 'Engagement', 'chevron_right', 'Views', '7,335', 'trending_up', '1.6%', 'Interactions', '3,388', 'trending_down', '17.3%', 'Reviews', 'chevron_right', 'Google review score', '4.5',
)

describe('les performances', () => {
  it.each([['en français', OVERVIEW_FR], ['en anglais', OVERVIEW_EN]])('vue d’ensemble %s', (_, text) => {
    expect(readOverview(text)).toEqual({ period: { from: '2026-07', to: '2026-12' }, views: { value: 7335, change: 1.6 }, interactions: { value: 3388, change: -17.3 } })
  })

  it('sans comparaison de Google, l’écart reste inconnu', () => {
    expect(readOverview(lines('Vues', '443', 'Interactions', '278', 'Avis'))).toMatchObject({ views: { value: 443, change: null }, interactions: { value: 278, change: null } })
  })

  it('un écart de plus de mille pour cent', () => {
    expect(readOverview(lines('Vues', '12', 'trending_up', '1\u202f126,3\u00a0%')).views).toEqual({ value: 12, change: 1126.3 })
  })

  it('un écran inconnu ne donne aucun chiffre, jamais zéro', () => {
    expect(readOverview('Un problème est survenu.\nOK')).toEqual({ period: null, views: null, interactions: null })
    expect(readEngagement('Un problème est survenu.\nOK')).toEqual({ months: [], calls: null, directions: null, websiteClicks: null })
    expect(readSearches('Un problème est survenu.\nOK')).toEqual({ searches: [], searchesTotal: null })
  })

  it('engagements : mois par mois, et par geste', () => {
    const text = lines(
      'Engagement avec la fiche', 'Toutes les interactions', 'Appels', 'Réservations', 'Itinéraire', 'Clics vers le site Web', '3\u202f388', 'trending_up', '17,3\u00a0%',
      'Mois\tInteractions', 'juillet 2026\t685', 'août 2026\t966', 'décembre 2026\t272', 'Toutes les interactions', '3\u00a0k', 'Appels', '978', 'Réservations', '0', 'Itinéraire', '640', 'Clics vers le site Web', '2\u00a0k',
    )
    expect(readEngagement(text)).toEqual({
      months: [{ month: '2026-07', interactions: 685 }, { month: '2026-08', interactions: 966 }, { month: '2026-12', interactions: 272 }],
      calls: { value: 978, rounded: false, change: null },
      directions: { value: 640, rounded: false, change: null },
      websiteClicks: { value: 2000, rounded: true, change: null },
    })
  })

  it('le chiffre exact d’un geste, une fois choisi', () => {
    expect(readHeadFigure(lines('Toutes les interactions', 'Appels', 'Itinéraire', 'Clics vers le site Web', '1\u202f770', 'trending_up', '23,6\u00a0%'))).toBe(1770)
    expect(readHeadFigure('Performances')).toBeNull()
  })
})

describe('les recherches qui montrent la fiche', () => {
  it('avec un total', () => {
    const text = lines(
      'Audience', 'Comment les gens vous trouvent', "3\u202f214\u00a0recherches ont affiché votre fiche d'établissement dans les résultats de recherche", 'trending_up', '3,1\u00a0%', 'par rapport à juillet – novembre 2025',
      'menuisier troyes', '1\u202f073', 'menuisier', '379', 'Plus de commentaires', 'Principales recommandations', 'Complétez votre fiche',
    )
    expect(readSearches(text)).toEqual({ searches: [{ term: 'menuisier troyes', count: 1073, under: false }, { term: 'menuisier', count: 379, under: false }], searchesTotal: 3214 })
  })

  it('« moins de 15 » reste un plafond, et « moins de 50 » n’est pas un total', () => {
    const said = "Moins de 50\u00a0recherches ont affiché votre fiche d'établissement dans les résultats de recherche"
    expect(readSearches(lines(said, said, 'menuisier 10', '<15', 'moins de 15', 'Principales recommandations'))).toEqual({ searches: [{ term: 'menuisier 10', count: 15, under: true }], searchesTotal: null })
  })
})
