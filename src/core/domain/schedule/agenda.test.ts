import { describe, expect, it } from 'vitest'
import { AGENDA, cronExpression } from './agenda'
import { at, nthPass, type Rhythm } from './passes'

const crons = ({ passes, days }: Rhythm) => passes.map((pass) => cronExpression(pass, days))
const time = (day: string, hour: number, minute = 0) => ({ day, minutes: at(hour, minute) })

describe('AGENDA', () => {
  it('garde les heures du planificateur', () => {
    expect(crons(AGENDA.companies)).toEqual(['0 11 * * *'])
    expect(crons(AGENDA.night)).toEqual(['30 1 * * *'])
    expect(crons(AGENDA.places)).toEqual(['20 13 * * 1-5', '10 18 * * 1-5'])
    expect(crons(AGENDA.indexRequests)).toEqual(['0 10 * * *', '0 14 * * *', '30 17 * * *'])
    expect(crons(AGENDA.volumeRefresh)).toEqual(['50 10 * * *'])
    expect([AGENDA.searchConsole, AGENDA.indexCheck, AGENDA.profiles, AGENDA.maps].flatMap(crons)).toEqual(['0 4 * * *', '0 5 * * *', '0 9 * * *', '0 16 * * *'])
  })

  it('n occupe jamais le Chrome du serveur deux fois a la meme heure', () => {
    const chrome = [AGENDA.planner, AGENDA.indexRequests, AGENDA.places, AGENDA.profiles, AGENDA.maps, AGENDA.posts].flatMap(({ passes }) => [...passes]).sort((a, b) => a - b)
    for (const [index, pass] of chrome.slice(1).entries()) expect(pass - chrome[index]).toBeGreaterThanOrEqual(20)
  })

  it('les volumes des prospects sont demandes apres le dernier passage sur Maps', () => {
    expect(AGENDA.volumes.passes).toEqual([at(19, 20)])
  })
})

describe('nthPass', () => {
  /** Wednesday 30 December 2026, 9:05 in Paris. */
  const NOW = new Date('2026-12-30T08:05:00Z')

  it('donne le prochain passage du jour, puis des jours suivants', () => {
    expect(nthPass(AGENDA.places, 1, NOW)).toEqual(time('2026-12-30', 13, 20))
    expect(nthPass(AGENDA.places, 3, NOW)).toEqual(time('2026-12-31', 13, 20))
    expect(nthPass(AGENDA.night, 1, NOW)).toEqual(time('2026-12-31', 1, 30))
  })

  it('saute le week-end pour Maps, et les jours feries pour l envoi', () => {
    const newYearsEve = new Date('2026-12-31T20:00:00Z')
    expect(nthPass(AGENDA.places, 1, newYearsEve)).toEqual(time('2027-01-01', 13, 20))
    expect(nthPass(AGENDA.places, 3, newYearsEve)).toEqual(time('2027-01-04', 13, 20))
    expect(nthPass(AGENDA.sending, 1, newYearsEve)).toEqual(time('2027-01-04', 9))
  })

  it('envoie toutes les dix minutes jusqu a 17 h 50', () => {
    expect(nthPass(AGENDA.sending, 1, NOW)).toEqual(time('2026-12-30', 9, 10))
    expect(AGENDA.sending.passes.at(-1)).toBe(at(17, 50))
  })

  it('attend le mardi pour les fiches', () => {
    expect(nthPass(AGENDA.profiles, 1, NOW)).toEqual(time('2027-01-05', 9))
  })

  it('un passage commence n est plus a venir', () => {
    expect(nthPass(AGENDA.night, 1, new Date('2026-12-30T00:30:00Z'))).toEqual(time('2026-12-31', 1, 30))
  })
})
