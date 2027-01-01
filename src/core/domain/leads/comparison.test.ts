import { describe, expect, it } from 'vitest'
import type { AuditPlace, AuditReport, AuditRival, PhoneTest } from './audit'
import { comparedRows, customersAtStake, emailGaps, firstSteps, headlineOf, homeChecks, provenGaps } from './comparison'
import { reasonsToWrite } from './reasons'

const phone = (speed: number | null, mainContentMs: number | null): PhoneTest => ({ speed, accessibility: 90, quality: 90, seo: 90, mainContentMs })
const PLACE: AuditPlace = { query: 'plombier Brest', outcome: 'ranked', rank: 14, resultsRead: 57, readOn: '2026-12-30', own: { rating: 4.8, reviews: 100 }, leaders: [] }
const ABSENT: AuditPlace = { ...PLACE, outcome: 'absent', rank: null, own: null }
const RIVAL: AuditRival = { rank: 1, name: 'Alpha', website: 'https://alpha.test/', rating: 4.9, reviews: 130, pages: 55, test: phone(72, 7_700) }

function report(overrides: Partial<AuditReport> = {}): AuditReport {
  return {
    version: 2, siteUrl: 'https://site.test/', readOn: '2026-12-31', seen: null, launch: null,
    checks: [{ id: 'pages', verdict: 'ok', value: 40 }],
    place: PLACE, rival: RIVAL, shop: null, demand: null, test: phone(86, 2_400), ...overrides,
  }
}
const sides = (overrides: Partial<AuditReport> = {}) => Object.fromEntries(comparedRows(report(overrides)).map(({ id, side }) => [id, side]))

describe('comparedRows — chiffre contre chiffre', () => {
  it('un petit ecart n est pas un retard', () => {
    expect(sides()).toEqual({ place: 'behind', reviews: 'even', rating: 'even', pages: 'even', display: 'ahead' })
  })

  it('la moitie ou moins se voit', () => {
    const own = { rating: 4.5, reviews: 65 }
    expect(sides({ place: { ...PLACE, own }, checks: [{ id: 'pages', verdict: 'ok', value: 5 }], test: phone(30, 9_000) })).toMatchObject({ reviews: 'behind', rating: 'behind', pages: 'behind', display: 'behind' })
  })

  it('sans fiche, zero avis ; un nombre que Google cache reste inconnu', () => {
    expect(comparedRows(report({ place: ABSENT })).find(({ id }) => id === 'reviews')).toEqual({ id: 'reviews', side: 'behind', own: 0, rival: 130 })
    expect(sides({ place: { ...PLACE, own: { rating: 4.8, reviews: null } } }).reviews).toBe('unknown')
    expect(sides({ place: { ...PLACE, outcome: 'unsure', rank: null, own: null } })).toMatchObject({ place: 'unknown', reviews: 'unknown' })
  })

  it('ce qui n a pas ete lu chez le concurrent n a pas de ligne', () => {
    expect(sides({ rival: { ...RIVAL, rating: null, reviews: null, pages: null, test: null } })).toEqual({ place: 'behind' })
    expect(comparedRows(report({ rival: null }))).toEqual([])
    expect(comparedRows(report({ place: null }))).toEqual([])
  })

  it('devant lui, aucun ecart n est prouve (A5)', () => {
    expect(provenGaps(report({ place: { ...PLACE, rank: 1, own: { rating: 5, reviews: 200 } }, rival: { ...RIVAL, rank: 2 }, checks: [{ id: 'pages', verdict: 'ok', value: 60 }] }))).toEqual([])
  })
})

describe('reasonsToWrite — ce que la nuit compte avant de preparer un e-mail', () => {
  it('un site en preparation en est une, meme sans concurrent (P10) ; un site ouvert sans ecart, aucune', () => {
    const launch = { announced: 'bientôt en ligne', noindex: false, words: 12, tool: 'crm' as const }
    expect(reasonsToWrite(report({ launch, place: null, rival: null, checks: [], test: null }))).toBe(1)
    expect(reasonsToWrite(report({ launch, place: ABSENT }))).toBeGreaterThan(1)
    expect(reasonsToWrite(report({ place: null, rival: null }))).toBe(0)
  })
})

describe('emailGaps — pas d ecart prouve, pas d e-mail (A5, P9c)', () => {
  const gaps = (overrides: Partial<AuditReport> = {}) => emailGaps(report(overrides)).map(({ id }) => id)
  const own = { rating: 4.8, reviews: 12 }

  it('la place d abord, puis ce que le concurrent a de plus', () => {
    expect(gaps({ place: { ...PLACE, own } })).toEqual(['place', 'reviews'])
    expect(gaps({ place: ABSENT })).toEqual(['place', 'reviews'])
  })

  it('deuxieme ou troisieme, la place seule n est pas un ecart', () => {
    expect(gaps({ place: { ...PLACE, rank: 3 } })).toEqual([])
    expect(gaps({ place: { ...PLACE, rank: 3, own } })).toEqual(['reviews'])
    expect(gaps({ place: { ...PLACE, rank: 4 } })).toEqual(['place'])
  })

  it('le premier n a rien a envier, meme avec moins d avis', () => {
    expect(gaps({ place: { ...PLACE, rank: 1, own }, rival: { ...RIVAL, rank: 2 } })).toEqual([])
  })

  it('sans place lue ou sans concurrent, rien', () => {
    expect(gaps({ place: null })).toEqual([])
    expect(gaps({ rival: null })).toEqual([])
  })
})

describe('homeChecks — la mesure de Google parle avant la notre', () => {
  const speed = { id: 'speed', verdict: 'ok', value: 740 } as const
  const seen = (test: PhoneTest | null) => homeChecks(report({ checks: [speed], test }))

  it.each([
    [2_400, 'ok'],
    // Shown « 2,5 s », as the figure Google advises.
    [2_549, 'ok'],
    [2_600, 'warn'],
    [4_000, 'warn'],
    [7_100, 'bad'],
  ])('affiche en %i ms : %s', (ms, verdict) => {
    expect(seen(phone(76, ms))).toEqual([{ id: 'display', verdict, value: ms }])
  })

  it('sans test, ou sans temps mesure, rien d invente', () => {
    expect(seen(null)).toEqual([speed])
    expect(seen(phone(76, null))).toEqual([])
  })

  it('un serveur lent reste dit a cote, le pire d abord', () => {
    const slow = { id: 'speed', verdict: 'bad', value: 3_400 } as const
    expect(homeChecks(report({ checks: [slow], test: phone(76, 3_000) })).map(({ id }) => id)).toEqual(['speed', 'display'])
  })
})

describe('headlineOf — ce que la page dit d abord', () => {
  it.each([
    ['un bon site que personne ne trouve', { place: ABSENT }, 'hidden'],
    ['un site a corriger, absent', { place: ABSENT, checks: [{ id: 'https', verdict: 'bad', value: null }] }, 'absent'],
    ['un site que Google trouve lent, absent', { place: ABSENT, test: phone(31, 9_000) }, 'absent'],
    ['un site bien note mais lent a s afficher, absent', { place: ABSENT, test: phone(76, 7_100) }, 'absent'],
    ['une fiche hors de la liste', { place: { ...PLACE, outcome: 'unranked', rank: null } }, 'unlisted'],
    ['le premier', { place: { ...PLACE, rank: 1 } }, 'first'],
    ['parmi les trois que Google montre', { place: { ...PLACE, rank: 3 } }, 'shown'],
    ['plus bas', {}, 'below'],
    ['rien de sur', { place: { ...PLACE, outcome: 'unsure', rank: null } }, 'unsure'],
    ['aucune recherche faite', { place: null }, 'site'],
  ] as Array<[string, Partial<AuditReport>, string]>)('%s', (_what, overrides, expected) => {
    expect(headlineOf(report(overrides))).toBe(expected)
  })
})

describe('firstSteps — trois gestes au plus', () => {
  it('la fiche, les avis, puis les pages', () => {
    expect(firstSteps(report({ place: ABSENT, checks: [{ id: 'pages', verdict: 'warn', value: 1 }, { id: 'title', verdict: 'warn', value: 8 }] }))).toEqual(['create_profile', 'reviews', 'pages'])
  })

  it('un site cache a Google passe avant tout', () => {
    expect(firstSteps(report({ checks: [{ id: 'indexable', verdict: 'bad', value: null }] }))[0]).toBe('indexable')
  })

  it('un affichage lent est a reprendre, meme avec une note correcte', () => {
    expect(firstSteps(report({ place: null, rival: null, test: phone(76, 7_100) }))).toEqual(['speed'])
  })

  it('rien a faire, rien de dit', () => {
    expect(firstSteps(report({ place: { ...PLACE, rank: 1 } }))).toEqual([])
  })
})

describe('customersAtStake — ce qu une des premieres places peut amener (A7)', () => {
  const demand = { low: 100, high: 1_000, readOn: '2026-12-30' }
  const at = (overrides: Partial<AuditReport>) => customersAtStake(report({ demand, ...overrides }))

  it('se dit a qui n est pas parmi les trois premiers, meme sans fiche ou de place incertaine', () => {
    const customers = { low: 1, high: 15, per: 'month' }
    expect(at({ place: { ...PLACE, rank: 4 } })).toEqual(customers)
    expect(at({ place: ABSENT })).toEqual(customers)
    expect(at({ place: { ...ABSENT, outcome: 'unsure' } })).toEqual(customers)
  })

  it('jamais a qui y est deja, ni sans recherche, ni sans volume', () => {
    expect(at({ place: { ...PLACE, rank: 3 } })).toBeNull()
    expect(at({ place: null })).toBeNull()
    expect(at({ demand: null })).toBeNull()
  })
})
