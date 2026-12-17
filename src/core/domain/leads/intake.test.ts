import { describe, expect, it } from 'vitest'
import { INTAKE_EXCLUSIONS, intakeVerdict, summarizeIntake, type CreatedCompany, type IntakeContext } from './intake'

/** A plumbing SARL created yesterday: everything a kept company looks like. */
function company(overrides: Partial<CreatedCompany> = {}): CreatedCompany {
  return {
    siren: '732829320',
    siret: '73282932000074',
    name: 'PLOMBERIE DU LAC',
    legalCategory: '5499',
    activity: '43.22A',
    activityNomenclature: 'NAFRev2',
    diffusion: 'O',
    administrativeState: 'A',
    createdOn: '2026-12-13',
    address: { street: '12 RUE DES TANNEURS', postalCode: '10000', city: 'TROYES', cityCode: '10387' },
    ...overrides,
  }
}

const NONE: IntakeContext = { opposedSirens: new Set() }

describe('intakeVerdict — R1, les exclusions absolues', () => {
  it('garde une societe commerciale diffusible, active, nommee et datee', () => {
    expect(intakeVerdict(company(), NONE)).toEqual({ kept: true })
  })

  it("ecarte toute fiche qui n'est pas diffusible, quel que soit le reste", () => {
    for (const diffusion of ['P', 'N', '', 'o']) {
      expect(intakeVerdict(company({ diffusion }), NONE), diffusion).toEqual({ kept: false, reason: 'diffusion_partielle' })
    }
    // Diffusion partielle ET holding : c'est l'opposition a la prospection qui compte.
    expect(intakeVerdict(company({ diffusion: 'P', activity: '64.20Z' }), NONE)).toEqual({ kept: false, reason: 'diffusion_partielle' })
  })

  it("ecarte une entreprise dont le SIREN est sur la liste d'opposition", () => {
    expect(intakeVerdict(company(), { opposedSirens: new Set(['732829320']) })).toEqual({ kept: false, reason: 'opposition' })
  })
})

describe('intakeVerdict — R2 et R3, ce qui n a pas l usage d un site', () => {
  it('ecarte les entrepreneurs individuels, micro-entrepreneurs compris (R3)', () => {
    expect(intakeVerdict(company({ legalCategory: '1000' }), NONE)).toEqual({ kept: false, reason: 'personne_physique' })
  })

  it('ecarte les SCI et les societes civiles patrimoniales ou de moyens', () => {
    for (const category of ['6540', '6541', '6521', '6533', '6534', '6589', '6599']) {
      expect(intakeVerdict(company({ legalCategory: category }), NONE), category).toEqual({ kept: false, reason: 'societe_civile' })
    }
  })

  it('garde les societes civiles professionnelles : avocats, medecins, geometres, architectes', () => {
    for (const category of ['6561', '6565', '6571', '6577', '6578', '6585']) {
      expect(intakeVerdict(company({ legalCategory: category, activity: '71.11Z' }), NONE), category).toEqual({ kept: true })
    }
  })

  it('ecarte les holdings, en NAF rev. 2 comme en NAF 2025, et elles seules dans la division 64', () => {
    expect(intakeVerdict(company({ activity: '64.20Z' }), NONE)).toEqual({ kept: false, reason: 'holding' })
    for (const activity of ['64.21Y', '64.22Y']) {
      expect(intakeVerdict(company({ activity, activityNomenclature: 'NAF25' }), NONE), activity).toEqual({ kept: false, reason: 'holding' })
    }
    expect(intakeVerdict(company({ activity: '64.19Z' }), NONE)).toEqual({ kept: true })
  })

  it('ecarte les sieges sociaux (70.10), le code que declarent en fait la plupart des holdings, mais pas le conseil (70.2)', () => {
    expect(intakeVerdict(company({ legalCategory: '5710', activity: '70.10Z' }), NONE)).toEqual({ kept: false, reason: 'holding' })
    expect(intakeVerdict(company({ activity: '70.10Y', activityNomenclature: 'NAF25' }), NONE)).toEqual({ kept: false, reason: 'holding' })
    expect(intakeVerdict(company({ activity: '70.22Z' }), NONE)).toEqual({ kept: true })
  })

  it('ecarte le patrimoine : location immobiliere (68.20) et indivisions, mais pas les agences ni les marchands de biens', () => {
    for (const activity of ['68.20A', '68.20B']) {
      expect(intakeVerdict(company({ legalCategory: '5710', activity }), NONE), activity).toEqual({ kept: false, reason: 'patrimoine' })
    }
    for (const category of ['2110', '2120']) {
      expect(intakeVerdict(company({ legalCategory: category, activity: '55.20Z' }), NONE), category).toEqual({ kept: false, reason: 'patrimoine' })
    }
    for (const activity of ['68.31Z', '68.10Z']) {
      expect(intakeVerdict(company({ activity }), NONE), activity).toEqual({ kept: true })
    }
  })

  it('ecarte les associations, sauf les associations d avocats (9224), gardees comme un cabinet', () => {
    for (const category of ['9210', '9220', '9221', '9230', '9260']) {
      expect(intakeVerdict(company({ legalCategory: category, activity: '94.99Z' }), NONE), category).toEqual({ kept: false, reason: 'association' })
    }
    expect(intakeVerdict(company({ legalCategory: '9224', activity: '69.10Z' }), NONE)).toEqual({ kept: true })
  })

  it('ecarte les societes etrangeres non immatriculees en France, pas celles qui le sont', () => {
    expect(intakeVerdict(company({ legalCategory: '3220', activity: '47.91B' }), NONE)).toEqual({ kept: false, reason: 'societe_etrangere' })
    expect(intakeVerdict(company({ legalCategory: '3120' }), NONE)).toEqual({ kept: true })
  })

  it('ecarte le secteur public, par la forme juridique ou par l activite', () => {
    for (const category of ['7210', '7389', '4110']) {
      expect(intakeVerdict(company({ legalCategory: category }), NONE), category).toEqual({ kept: false, reason: 'secteur_public' })
    }
    expect(intakeVerdict(company({ activity: '84.11Z' }), NONE)).toEqual({ kept: false, reason: 'secteur_public' })
  })
})

describe('intakeVerdict — ce qui ne permet pas d ecrire', () => {
  it('ecarte une entreprise deja cessee', () => {
    expect(intakeVerdict(company({ administrativeState: 'C' }), NONE)).toEqual({ kept: false, reason: 'cessee' })
  })

  it('ecarte une fiche sans nom ou sans date de creation lisible', () => {
    expect(intakeVerdict(company({ name: null }), NONE)).toEqual({ kept: false, reason: 'incomplete' })
    expect(intakeVerdict(company({ name: '   ' }), NONE)).toEqual({ kept: false, reason: 'incomplete' })
    expect(intakeVerdict(company({ createdOn: '' }), NONE)).toEqual({ kept: false, reason: 'incomplete' })
  })

  it('ecarte une fiche sans numero d entreprise ou de siege lisible', () => {
    expect(intakeVerdict(company({ siren: '' }), NONE)).toEqual({ kept: false, reason: 'incomplete' })
    expect(intakeVerdict(company({ siret: '7328293200007' }), NONE)).toEqual({ kept: false, reason: 'incomplete' })
  })

  it('garde une entreprise sans activite connue : rien ne permet de dire qu elle n a pas l usage d un site', () => {
    expect(intakeVerdict(company({ activity: null, activityNomenclature: null }), NONE)).toEqual({ kept: true })
  })
})

describe('summarizeIntake', () => {
  it('compte les lues, les gardees et les ecartees par motif', () => {
    const verdicts = [
      intakeVerdict(company(), NONE),
      intakeVerdict(company({ legalCategory: '1000' }), NONE),
      intakeVerdict(company({ legalCategory: '1000' }), NONE),
      intakeVerdict(company({ diffusion: 'P' }), NONE),
    ]
    expect(summarizeIntake(verdicts)).toEqual({ read: 4, kept: 1, excluded: { personne_physique: 2, diffusion_partielle: 1 } })
    expect(summarizeIntake([])).toEqual({ read: 0, kept: 0, excluded: {} })
  })

  it('nomme chaque motif une fois', () => {
    expect(new Set(INTAKE_EXCLUSIONS).size).toBe(INTAKE_EXCLUSIONS.length)
  })
})
