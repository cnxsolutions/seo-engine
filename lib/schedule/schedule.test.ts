import { describe, expect, it } from 'vitest'
import { AGENDA } from '@/src/core/domain/schedule/agenda'
import { at } from '@/src/core/domain/schedule/passes'
import { passLabel, pastMomentLabel, rhythmLabel } from './labels'
import { PROSPECTING_TASKS, scheduleLines, TASK_GROUPS, type ScheduleState } from './tasks'

/** Wednesday 30 December 2026, 9:05 in Paris. */
const NOW = new Date('2026-12-30T08:05:00Z')
const time = (day: string, hour: number, minute = 0) => ({ day, minutes: at(hour, minute) })

describe('passLabel', () => {
  it.each([
    [time('2026-12-30', 13, 20), 'aujourd’hui à 13 h 20'],
    [time('2026-12-31', 11), 'demain à 11 h'],
    [time('2026-12-31', 1, 30), 'cette nuit à 1 h 30'],
    [time('2027-01-01', 1, 30), 'vendredi 1 janvier à 1 h 30'],
  ])('%o se dit « %s »', (pass, label) => {
    expect(passLabel(pass, NOW)).toBe(label)
  })

  it('donne une fourchette quand la tache part avec un retard au hasard', () => {
    expect(passLabel(time('2026-12-30', 12, 50), NOW, 20)).toBe('aujourd’hui entre 12 h 50 et 13 h 10')
  })

  it('en pleine nuit, ne confond pas celle-ci et la suivante', () => {
    expect(passLabel(time('2026-12-31', 1, 30), new Date('2026-12-30T23:30:00Z'))).toBe('cette nuit à 1 h 30')
    expect(passLabel(time('2027-01-01', 1, 30), new Date('2026-12-31T01:00:00Z'))).toBe('la nuit prochaine à 1 h 30')
  })
})

describe('rhythmLabel', () => {
  it('dit les jours et les heures', () => {
    expect(rhythmLabel(AGENDA.night)).toBe('chaque nuit à 1 h 30')
    expect(rhythmLabel(AGENDA.places)).toBe('du lundi au vendredi à 13 h 20 et 18 h 10')
    expect(rhythmLabel(AGENDA.maps)).toBe('chaque mardi à 16 h')
    expect(rhythmLabel(AGENDA.indexRequests)).toBe('chaque jour à 10 h, 14 h et 17 h 30')
  })
})

it('pastMomentLabel dit le jour et l heure de Paris', () => {
  expect(pastMomentLabel('2026-12-30T00:41:39Z', NOW)).toBe('aujourd’hui à 1 h 41')
  expect(pastMomentLabel('2026-12-24T10:02:00Z', NOW)).toBe('le 24 décembre à 11 h 02')
})

describe('scheduleLines', () => {
  const IDLE: ScheduleState = { stops: {}, last: {} }
  const nexts = (state: ScheduleState) => Object.fromEntries(scheduleLines(PROSPECTING_TASKS, state, NOW).map(({ id, next }) => [id, next]))

  it('donne le prochain passage de chaque etape de la prospection', () => {
    expect(nexts(IDLE)).toEqual({
      companies: 'aujourd’hui à 11 h',
      sites: 'cette nuit à 1 h 30',
      reading: 'demain à 6 h',
      shops: 'demain à 6 h',
      places: 'aujourd’hui à 13 h 20',
      volumes: 'aujourd’hui entre 19 h 20 et 19 h 40',
      audits: 'cette nuit à 1 h 30',
      messages: 'cette nuit à 1 h 30',
      sending: 'aujourd’hui à 9 h 10',
    })
  })

  it('n annonce aucune heure a ce qui est a l arret, et dit pourquoi', () => {
    const stop = { reason: 'Google demande de se reconnecter', href: '/dashboard' }
    const lines = scheduleLines(PROSPECTING_TASKS, { stops: { browser: stop }, last: { audits: 'aujourd’hui à 1 h 41', places: null } }, NOW)
    expect(lines.find(({ id }) => id === 'places')).toMatchObject({ next: null, stop, last: null, rhythm: 'du lundi au vendredi à 13 h 20 et 18 h 10' })
    expect(lines.find(({ id }) => id === 'audits')).toMatchObject({ next: 'cette nuit à 1 h 30', stop: null, last: 'aujourd’hui à 1 h 41' })
  })

  it('sans cle SerpApi, seules les boutiques attendent : le tri tourne', () => {
    const stop = { reason: 'La clé SerpApi manque', href: '/parametres' }
    const lines = scheduleLines(PROSPECTING_TASKS, { stops: { search: stop }, last: {} }, NOW)
    expect(lines.filter((line) => line.stop !== null).map(({ id }) => id)).toEqual(['shops'])
  })

  it('une prospection coupee arrete toutes ses etapes', () => {
    const off = { reason: 'La collecte est coupée', href: '/parametres' }
    const lines = scheduleLines(PROSPECTING_TASKS, { stops: { prospecting: off, sending: off }, last: {} }, NOW)
    expect(lines.every(({ next, stop }) => next === null && stop === off)).toBe(true)
  })

  it('chaque tache a son heure, ou dit ce qui la lance', () => {
    const lines = TASK_GROUPS.flatMap(({ tasks }) => scheduleLines(tasks, IDLE, NOW))
    expect(new Set(lines.map(({ id }) => id)).size).toBe(lines.length)
    for (const { rhythm } of lines) expect(rhythm).toMatch(/^(chaque|du lundi|toutes les|juste avant)/)
  })
})
