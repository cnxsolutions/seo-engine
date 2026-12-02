// ─────────────────────────────────────────────────────────────────────────────
// The department of each commune — tests
// SEO Engine - « Reims (Marne) », never « Reims (Aube) ».
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it, vi } from 'vitest'
import {
  campaignDepartments,
  chooseDepartment,
  communeKey,
  departmentOf,
  exactCandidates,
  resolveCityDepartment,
  resolveCommuneDepartments,
  type DepartmentLookup,
} from './departments'

// What geo.api.gouv.fr answers, reduced to the names of the departments.
const REFERENTIAL: Record<string, readonly string[]> = {
  reims: ['Marne'],
  sens: ['Yonne'],
  auxerre: ['Yonne'],
  'chalons en champagne': ['Marne'],
  'saint julien': ['Var', "Côtes-d'Armor", "Côte-d'Or", 'Rhône'],
}

const lookup: DepartmentLookup = async (commune) => REFERENTIAL[communeKey(commune)] ?? []
const unreachable: DepartmentLookup = async () => null

// The campaign of the bug: typed from Troyes, the form's « Aube » left in place.
const CNX = {
  communes: ['Troyes', 'Reims', 'Châlons-en-Champagne', 'Sens', 'Auxerre', 'Romilly-sur-Seine'],
  department: 'Aube',
}

describe('the department of a commune', () => {
  it('takes the referential over the form: Reims is in the Marne, whatever the campaign says', async () => {
    const departments = await resolveCommuneDepartments(CNX, lookup)
    expect(departmentOf(CNX, 'Reims', departments)).toBe('Marne')
    expect(departmentOf(CNX, 'Sens', departments)).toBe('Yonne')
    expect(departmentOf(CNX, 'chalons en champagne', departments)).toBe('Marne')
    expect(departmentOf(CNX, 'Troyes', departments)).toBe('Aube')
    expect(campaignDepartments(CNX, departments)).toEqual(['Aube', 'Marne', 'Yonne'])
  })

  it('reads the static Aube table before asking the network', async () => {
    const asked = vi.fn(lookup)
    await resolveCommuneDepartments({ communes: ['Troyes', 'Romilly-sur-Seine', 'Sainte-Savine'], department: '' }, asked)
    expect(asked).not.toHaveBeenCalled()
  })

  it('names no department rather than a wrong one', () => {
    // Referential unreachable.
    expect(chooseDepartment(null, 'Aube')).toBe('')
    // Homonyms, the declared department not among them.
    expect(chooseDepartment(['Var', 'Rhône'], 'Aube')).toBe('')
  })

  it('settles homonyms with the declared department when it is one of them', () => {
    expect(chooseDepartment(['Var', "Côte-d'Or", 'Rhône'], "cote d'or")).toBe("Côte-d'Or")
  })

  it('keeps the declared department for a zone the referential does not know', async () => {
    expect(await resolveCityDepartment({ communes: ['Grand Troyes'], department: 'Aube' }, 'Grand Troyes', lookup)).toBe('Aube')
    expect(await resolveCityDepartment({ communes: ['Grand Troyes'], department: '' }, 'Grand Troyes', lookup)).toBe('')
  })

  it('writes no department when the referential cannot be asked', async () => {
    const departments = await resolveCommuneDepartments(CNX, unreachable)
    expect(departmentOf(CNX, 'Reims', departments)).toBe('')
    // The static table still answers for the Aube.
    expect(departmentOf(CNX, 'Troyes', departments)).toBe('Aube')
  })

  it('has no department at all on a national campaign', async () => {
    const national = { communes: ['tous'], department: 'Aube' }
    expect(await resolveCityDepartment(national, 'Reims', lookup)).toBe('')
    expect(campaignDepartments(national, await resolveCommuneDepartments(national, lookup))).toEqual([])
  })

  it('gives a town outside the list the declared department, as before', () => {
    expect(departmentOf(CNX, 'Épernay', new Map())).toBe('Aube')
  })
})

describe('reading geo.api.gouv.fr', () => {
  it('keeps the exact names only — « Sens », not « Sens-de-Bretagne »', () => {
    const body = [
      { nom: 'Sens', departement: { code: '89', nom: 'Yonne' } },
      { nom: 'Sens-de-Bretagne', departement: { code: '35', nom: 'Ille-et-Vilaine' } },
      { nom: 'Saint-Denis-lès-Sens', departement: { code: '89', nom: 'Yonne' } },
    ]
    expect(exactCandidates('Sens', body)).toEqual(['Yonne'])
  })

  it('returns every department of homonyms, once each', () => {
    const body = [
      { nom: 'Saint-Julien', departement: { nom: 'Var' } },
      { nom: 'Saint-Julien', departement: { nom: 'Rhône' } },
      { nom: 'Saint-Julien', departement: { nom: 'Var' } },
    ]
    expect(exactCandidates('saint julien', body)).toEqual(['Var', 'Rhône'])
  })

  it('reads an unknown name as « no commune » and a malformed answer as « not asked »', () => {
    expect(exactCandidates('Grand Troyes', [])).toEqual([])
    expect(exactCandidates('Reims', { error: 'down' })).toBeNull()
  })
})
