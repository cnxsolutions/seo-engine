import { describe, expect, it } from 'vitest'
import type { Measured, Movement } from '@/src/core/domain/gbp/ranking'
import {
  areaOf, aroundLabel, followedKeywords, keywordChoices, mapsSentence, mapsTitle, measureNote, measureState, movementLabel, movementTone, placeBadge,
} from './maps-state'
import type { LocalKeyword, MapsProfile } from './maps-store'

const NOW = new Date('2026-12-26T09:00:00Z')
const LEADERS = ['Alpha', 'Beta', 'Gamma']
const measured = (day: string, rank: number | null, overrides: Partial<Measured> = {}): Measured => ({
  measured_on: day, outcome: rank === null ? 'absent' : 'found', rank, results_read: 56, leaders: LEADERS, ...overrides,
})
const keyword = (id: string, overrides: Partial<LocalKeyword> = {}): LocalKeyword => ({ id, keyword: id, keyword_key: id, service: 'Sites', source: 'tool', tracked: true, ...overrides })
/** One keyword per pair « this week, last week ». */
const followed = (...pairs: Array<[number | null, (number | null)?]>) =>
  followedKeywords(
    pairs.map((_, index) => keyword(`mot ${index}`)),
    new Map(pairs.map(([now, before], index) => [`mot ${index}`, [measured('2026-12-22', now), ...(before === undefined ? [] : [measured('2026-12-15', before)])]])),
  )
const only = (...history: Measured[]) => followedKeywords([keyword('a')], new Map([['a', history]]))[0].track
const profile = (overrides: Partial<MapsProfile> = {}): MapsProfile => ({
  id: 'p', site_id: 's', business_name: 'Plomberie Martin', feature: '42', address_line: '1 rue Test, 10000 Troyes, France',
  ranked_tried_at: null, ranked_outcome: null, ranked_detail: null, search_area: null, search_lat: null, search_lng: null, ...overrides,
})

describe('the rows', () => {
  it('go from the best place to what was never read, without the keywords left aside', () => {
    const rows = followedKeywords([keyword('nouveau'), keyword('absent'), keyword('loin'), keyword('devant'), keyword('écarté', { tracked: false })], new Map([
      ['absent', [measured('2026-12-22', null)]], ['loin', [measured('2026-12-22', 17)]], ['devant', [measured('2026-12-15', 9), measured('2026-12-22', 2)]],
    ]))
    expect(rows.map(({ keyword: text }) => text)).toEqual(['devant', 'loin', 'absent', 'nouveau'])
    expect(rows[0].history.map(({ measured_on: day }) => day)).toEqual(['2026-12-22', '2026-12-15'])
  })

  it('« absent » and « not read yet » never look alike', () => {
    expect(placeBadge(only(measured('2026-12-22', 1)))).toEqual({ label: '1re', tone: 'good' })
    expect(placeBadge(only(measured('2026-12-22', 7)))).toEqual({ label: '7e', tone: 'info' })
    expect(placeBadge(only(measured('2026-12-22', 17)))).toEqual({ label: '17e', tone: 'muted' })
    expect(placeBadge(only(measured('2026-12-22', null)))).toEqual({ label: 'Absente', tone: 'warning' })
    expect(placeBadge(only())).toEqual({ label: 'Pas encore lue', tone: 'muted' })
  })

  it.each<[Movement | null, string, 'good' | 'bad' | null]>([
    [{ kind: 'up', places: 1 }, '1 place gagnée', 'good'],
    [{ kind: 'up', places: 3 }, '3 places gagnées', 'good'],
    [{ kind: 'down', places: 2 }, '2 places perdues', 'bad'],
    [{ kind: 'entered' }, 'Entrée dans la liste', 'good'],
    [{ kind: 'left', from: 12 }, 'Sortie de la liste, 12e avant', 'bad'],
    [{ kind: 'same' }, 'Même place', null],
    [{ kind: 'still-absent' }, 'Toujours absente', null],
    [{ kind: 'first' }, 'Première mesure', null],
    [null, '', null],
  ])('%j → %s', (movement, label, tone) => {
    expect(movementLabel(movement)).toBe(label)
    expect(movementTone(movement)).toBe(tone)
  })

  it('say who is ahead', () => {
    expect(aroundLabel(only(measured('2026-12-22', 17)), NOW)).toBe('En tête : Alpha, Beta, Gamma.')
    expect(aroundLabel(only(measured('2026-12-22', 3)), NOW)).toBe('Devant elle : Alpha, Beta.')
    expect(aroundLabel(only(measured('2026-12-22', 1)), NOW)).toBe('Devant 55 autres.')
    expect(aroundLabel(only(measured('2026-12-22', null)), NOW)).toBe('Pas parmi les 56 établissements montrés. En tête : Alpha, Beta, Gamma.')
    expect(aroundLabel(only(measured('2026-12-22', null, { results_read: 0, leaders: [] })), NOW)).toBe('Google Maps ne montre personne pour cette recherche.')
  })

  it('say when a place is older than the last try', () => {
    const missed = measured('2026-12-22', null, { outcome: 'unreadable', results_read: 0 })
    expect(aroundLabel(only(missed, measured('2026-12-15', 3)), NOW)).toMatch(/^Devant elle : Alpha, Beta\. Lue .*la dernière tentative n’a rien donné\.$/)
    expect(aroundLabel(only(missed), NOW)).toContain('n’a pas pu être lu')
    expect(aroundLabel(only(), NOW)).toBe('Sa place arrive avec la prochaine mesure.')
  })
})

describe('the title and the line of the card', () => {
  it.each<[Array<[number | null, (number | null)?]>, string]>([
    [[[1], [2], [12], [null]], 'Deux mots-clés sur quatre dans les trois premiers'],
    [[[1], [12]], 'Un mot-clé sur deux dans les trois premiers'],
    [[[1], [3]], 'Dans les trois premiers pour ses deux mots-clés'],
    [[[4], [null]], 'Pas encore dans les trois premiers, sur deux mots-clés'],
    [[[2]], 'Dans les trois premiers pour son mot-clé'],
    [[[9]], 'Pas dans les trois premiers pour son mot-clé'],
  ])('%j → %s', (pairs, title) => expect(mapsTitle(followed(...pairs))).toBe(title))

  it('count what the week moved', () => {
    expect(mapsSentence(followed([1, 4], [12, 20], [30, null], [8, 5]))).toBe('Sur Google Maps : un mot-clé sur quatre dans les trois premiers, 3 montent, 1 descend.')
    expect(mapsSentence(followed([1, 1], [12]))).toBe('Sur Google Maps : un mot-clé sur deux dans les trois premiers.')
    expect(mapsSentence(followedKeywords([keyword('a')], new Map()))).toBe('Sur Google Maps : sa place n’a pas encore été mesurée.')
  })
})

describe('the measure itself', () => {
  it('says from where, and when', () => {
    expect(measureNote(profile(), followed([1]), NOW)).toMatch(/^Ce que voit un client qui cherche depuis Troyes, sans compte Google\. Les publicités ne comptent pas\. Mesurée .+, puis chaque mardi\.$/)
    expect(measureNote(profile({ address_line: null }), [], NOW)).toBe('Ce que voit un client qui cherche dans sa ville, sans compte Google. Les publicités ne comptent pas. Mesurée chaque mardi.')
    expect(areaOf(profile({ search_area: '51100 Reims' }))).toBe('51100 Reims')
  })

  it('runs, went well, or says what stopped it', () => {
    const state = (outcome: string | null, at = '2026-12-26T08:58:00Z') => measureState(profile({ ranked_outcome: outcome, ranked_tried_at: at }), NOW)
    expect(state('running')).toEqual({ kind: 'running' })
    expect(state('ok')).toEqual({ kind: 'idle', problem: null })
    expect(state(null)).toEqual({ kind: 'idle', problem: null })
    for (const [outcome, words] of [['challenge', 'robot'], ['failed', 'n’a pas abouti'], ['busy', 'navigateur'], ['no_town', 'Indiquez sa ville']]) expect(state(outcome)).toMatchObject({ problem: expect.stringContaining(words) })
    expect(state('running', '2026-12-26T08:00:00Z')).toMatchObject({ kind: 'idle', problem: expect.stringContaining('en route') })
  })
})

describe('choosing the keywords', () => {
  const proposed = [
    keyword('création de site vitrine', { tracked: false }), keyword('agence web', { tracked: false }),
    keyword('agence seo', { tracked: false, service: 'Référencement' }), keyword('à moi', { tracked: false, service: null, source: 'owner' }),
  ]

  it('ticks the most general search of each service until something is chosen', () => {
    expect(keywordChoices(proposed).map(({ service, choices }) => [service, choices.filter(({ ticked }) => ticked).map(({ keyword: text }) => text)])).toEqual([
      ['Sites', ['agence web']], ['Référencement', ['agence seo']], ['Ajoutés par vous', ['à moi']],
    ])
  })

  it('then shows the choice as it is', () => {
    const chosen = proposed.map((item) => (item.id === 'création de site vitrine' ? { ...item, tracked: true } : item))
    expect(keywordChoices(chosen).flatMap(({ choices }) => choices.filter(({ ticked }) => ticked).map(({ keyword: text }) => text))).toEqual(['création de site vitrine'])
  })

  it('never ticks more than ten', () => {
    const many = Array.from({ length: 12 }, (_, index) => keyword(`mot ${index}`, { tracked: false, service: `Service ${index}` }))
    expect(keywordChoices(many).flatMap(({ choices }) => choices).filter(({ ticked }) => ticked)).toHaveLength(10)
  })
})
