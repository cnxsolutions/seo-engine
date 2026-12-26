import { describe, expect, it } from 'vitest'
import type { Measure, Profile, Review } from './profile-store'
import { changeLabel, countReviews, filterReviews, periodLabel, profileCard, profileLine, readReviewFilter, suggestedProfile, replyLabel } from './state'

/** Saturday 26 December 2026, 9:00 in Paris. */
const NOW = new Date('2026-12-26T08:00:00Z')

const profile = (overrides: Partial<Profile> = {}): Profile => ({
  id: 'p1', site_id: null, listing: '1234567890', business_name: 'Plomberie Martin', address_line: '3 rue Haute, Troyes', verified: true, listed_at: '',
  last_synced_at: '2026-12-22T08:00:00Z', read_tried_at: '2026-12-22T08:00:00Z', read_outcome: 'ok', read_detail: null, posting: 'off', posting_every_days: 7, ...overrides,
})
const measure = (overrides: Partial<Measure> = {}): Measure => ({
  measured_on: '2026-12-22', rating: 4.5, review_count: 86, period_from: '2026-07-01', period_to: '2026-11-30', views: 7335, views_change: null,
  interactions: 3388, interactions_change: 17.3, calls: 210, directions: 1, website_clicks: 1770, months: [], searches: [], searches_total: null, ...overrides,
})
const review = (overrides: Partial<Review> = {}): Review => ({ id: 'r1', author: 'Client', rating: 5, body: null, reviewed_on: '2026-10-01', replied: true, set_aside_at: null, last_seen_on: '2026-12-22', ...overrides })

describe('profileLine', () => {
  it('says which profile, what people think of it, when it was read', () => {
    expect(profileLine(profile(), measure(), NOW)).toEqual({
      tone: 'good', label: 'Reliée', text: 'Plomberie Martin, 3 rue Haute, Troyes. 4,5 sur 5 d’après 86 avis. Lue le 22 décembre, puis chaque mardi.',
    })
    expect(profileLine(profile({ address_line: null }), measure({ rating: 5, review_count: 1 }), NOW).text).toMatch(/^Plomberie Martin\. 5,0 sur 5 d’après un avis\./)
  })

  it.each([
    ['Accès perdu', 'critical', { read_outcome: 'no_access' }],
    ['Pas validée', 'warning', { verified: false }],
    ['Pas encore lue', 'info', { last_synced_at: null, read_outcome: null }],
    ['Pas encore lue', 'warning', { last_synced_at: null, read_outcome: 'failed' }],
    ['Lecture en échec', 'warning', { read_outcome: 'failed' }],
  ] as const)('%s', (label, tone, overrides) => {
    expect(profileLine(profile(overrides), measure(), NOW)).toMatchObject({ label, tone })
  })
})

describe('suggestedProfile', () => {
  const site = { name: 'Martin', url: 'https://www.plomberie-martin.fr/' }

  it('recognises the site by its address, then by its name', () => {
    expect(suggestedProfile(site, [profile({ id: 'a', business_name: 'Plomberie MARTIN Troyes' }), profile({ id: 'b', business_name: 'Toitures Lambert' })])).toBe('a')
    expect(suggestedProfile({ ...site, url: 'https://autre.fr' }, [profile({ id: 'a', business_name: 'Établissements Martin' })])).toBe('a')
  })

  it('proposes nothing rather than guess', () => {
    const twins = [profile({ id: 'a' }), profile({ id: 'b' })]
    expect(suggestedProfile(site, twins)).toBeNull()
    expect(suggestedProfile(site, [profile({ site_id: 'other' })])).toBeNull()
    expect(suggestedProfile(site, [profile({ verified: false })])).toBeNull()
    expect(suggestedProfile({ name: 'Az', url: 'https://az.fr' }, [profile({ business_name: 'Az' })])).toBeNull()
    expect(suggestedProfile(site, [profile({ business_name: '***' })])).toBeNull()
  })
})

describe('changeLabel', () => {
  it.each([
    [null, null],
    [17.3, '17 % de plus qu’il y a un an'],
    [-8, '8 % de moins qu’il y a un an'],
    [0.2, 'autant qu’il y a un an'],
    [1340, '14 fois plus qu’il y a un an'],
  ])('%s', (change, label) => {
    expect(changeLabel(change)).toBe(label)
  })
})

describe('profileCard', () => {
  const sentence = (reviews: Review[], overrides: Partial<Measure> = {}) => profileCard(measure(overrides), reviews, NOW).sentence

  it('says first what waits for an answer', () => {
    expect(sentence([review({ rating: 2, replied: false }), review({ reviewed_on: '2026-12-21' })])).toBe('Un avis de 3 étoiles ou moins est sans réponse.')
    expect(sentence([review({ rating: 2, replied: true })])).not.toContain('étoiles')
  })

  it('then the news of the week, then a change that means something, then the calm', () => {
    expect(sentence([review({ reviewed_on: '2026-12-15' }), review({ reviewed_on: '2026-12-21' }), review({ reviewed_on: '2026-12-14' })])).toBe('2 nouveaux avis en une semaine.')
    expect(sentence([review()])).toBe('Elle fait agir plus de monde : 17 % de plus qu’il y a un an.')
    expect(sentence([review()], { interactions_change: -30 })).toBe('Elle fait agir moins de monde : 30 % de moins qu’il y a un an.')
    expect(sentence([review({ replied: false })], { interactions_change: 4 })).toBe('Un avis est sans réponse.')
    expect(sentence([review()], { interactions_change: null })).toBe('Rien à signaler : aucun avis n’attend de réponse.')
  })

  it('gives three figures, their months and the day they were read', () => {
    const card = profileCard(measure(), [review(), review({ replied: false })], NOW)
    expect(card.figures.map(({ value, label, hint }) => [value.replace(/\s/g, ' '), label, hint.replace(/\s/g, ' ')])).toEqual([
      ['4,5 sur 5', '86 avis', '1 sans réponse'],
      ['7 335', 'Vues de la fiche', 'Pas encore de comparaison'],
      ['3 388', 'Interactions', '210 appels, 1 itinéraire, 1 770 visites du site'],
    ])
    expect(card.note).toBe('Vues et interactions de juillet à novembre 2026. Lue le 22 décembre.')
  })

  it('never tells what Google did not show as nobody', () => {
    const card = profileCard(measure({ rating: null, review_count: null, views: null, interactions: null, interactions_change: null, calls: null, directions: null, website_clicks: null, period_from: null, period_to: null }), [], NOW)
    expect(card.figures.map(({ value }) => value)).toEqual(['—', '—', '—'])
    expect(card.figures[1].hint).toBe('Google ne les donne pas')
    expect(card.note).toBe('Lue le 22 décembre.')
  })
})

it('names the months once, and both years when they differ', () => {
  expect(periodLabel({ period_from: '2026-11-01', period_to: '2026-11-30' })).toBe('Vues et interactions de novembre 2026.')
  expect(periodLabel({ period_from: '2026-08-01', period_to: '2026-10-31' })).toBe('Vues et interactions d’août à octobre 2026.')
  expect(periodLabel({ period_from: '2025-12-01', period_to: '2026-02-28' })).toBe('Vues et interactions de décembre 2025 à février 2026.')
})

describe('the reviews, one by one', () => {
  const low = review({ id: 'low', rating: 1, replied: false, reviewed_on: '2026-01-01' })
  const recent = review({ id: 'recent', replied: false, reviewed_on: '2026-12-01' })
  const undated = review({ id: 'undated', replied: false, reviewed_on: null })
  const answered = review({ id: 'answered' })
  const all = [recent, answered, low, undated]

  it('shows those without an answer, the low ones first', () => {
    expect(filterReviews(all, 'sans-reponse').map(({ id }) => id)).toEqual(['low', 'recent', 'undated'])
    expect(filterReviews(all, 'tous')).toEqual(all)
    expect(countReviews(all)).toEqual({ 'sans-reponse': 3, tous: 4 })
  })

  it('no longer waits for one set aside: neither in the list, nor in the card', () => {
    const aside = { ...low, id: 'aside', set_aside_at: '2026-12-23T09:00:00Z' }
    expect(filterReviews([aside, recent], 'sans-reponse').map(({ id }) => id)).toEqual(['recent'])
    expect(countReviews([aside, recent])).toEqual({ 'sans-reponse': 1, tous: 2 })
    const card = profileCard(measure({ interactions_change: null }), [aside], NOW)
    expect([card.sentence, card.figures[0].hint]).toEqual(['Rien à signaler : aucun avis n’attend de réponse.', 'Aucun n’attend de réponse'])
    expect([aside, recent, answered].map(replyLabel)).toEqual(['Laissé sans réponse', 'Sans réponse', 'Répondu'])
  })

  it('reads an unknown filter as the first one', () => {
    expect(readReviewFilter('tous')).toBe('tous')
    expect(readReviewFilter('x')).toBe('sans-reponse')
    expect(readReviewFilter(undefined)).toBe('sans-reponse')
  })
})
