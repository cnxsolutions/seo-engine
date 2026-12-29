import { describe, expect, it } from 'vitest'
import { establishedWindow, nextDepartment, parseDepartments } from './established'

describe('les cabinets deja installes (P9e)', () => {
  it('lit les departements saisis, dans leur ordre, une fois chacun', () => {
    expect(parseDepartments('10, 2a;971 10\n75')).toEqual({ codes: ['10', '2A', '971', '75'], invalid: [] })
    expect(parseDepartments('  ')).toEqual({ codes: [], invalid: [] })
  })

  it.each(['1', '00', '20', '96', '975', 'Paris', '10*'])('refuse « %s »', (entry) => {
    expect(parseDepartments(entry)).toEqual({ codes: [], invalid: [entry.toUpperCase()] })
  })

  it('le premier de la liste pas encore lu, puis plus rien', () => {
    expect(nextDepartment(['10', '33'], new Set())).toBe('10')
    expect(nextDepartment(['10', '33'], new Set(['10', '59']))).toBe('33')
    expect(nextDepartment(['10'], new Set(['10']))).toBeNull()
    expect(nextDepartment([], new Set())).toBeNull()
  })

  it('se contacte des sa collecte, pendant 180 jours', () => {
    expect(establishedWindow('2026-12-30')).toEqual({ from: '2026-12-30', until: '2027-06-28' })
  })
})
