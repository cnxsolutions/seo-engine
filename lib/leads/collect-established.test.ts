import { describe, expect, it, vi } from 'vitest'
import { SireneUnavailableError } from '@/src/adapters/leads/sirene'
import type { CreatedCompany } from '@/src/core/domain/leads/intake'
import { collectEstablished, type EstablishedDeps } from './collect-established'

const NOW = new Date('2026-12-30T10:00:00Z')
const firm = (siren: string, overrides: Partial<CreatedCompany> = {}): CreatedCompany => ({
  siren, siret: `${siren}00017`, name: `CABINET ${siren}`, legalCategory: '5499', activity: '69.20Z', activityNomenclature: 'NAFRev2',
  diffusion: 'O', administrativeState: 'A', createdOn: '2004-03-01', address: { street: null, postalCode: '10000', city: 'TROYES', cityCode: '10387' }, ...overrides,
})

function setUp(overrides: Partial<EstablishedDeps> = {}) {
  const spies = {
    readEstablished: vi.fn<EstablishedDeps['readEstablished']>(async () => []),
    saveCompanies: vi.fn<EstablishedDeps['saveCompanies']>(async () => {}),
    startCollection: vi.fn<EstablishedDeps['startCollection']>(async () => {}),
    finishCollection: vi.fn<EstablishedDeps['finishCollection']>(async () => {}),
    failCollection: vi.fn<EstablishedDeps['failCollection']>(async () => {}),
  }
  const deps: EstablishedDeps = {
    settings: async () => ({ enabled: true, sireneKey: 'cle' }),
    departments: async () => ['10', '33'],
    doneDepartments: async () => new Set(['10']),
    doneDaysSince: async () => new Set(),
    opposedSirens: async () => new Set(),
    now: () => NOW,
    ...spies,
    ...overrides,
  }
  return { deps, ...spies }
}

describe('collectEstablished — un departement par jour (P9e)', () => {
  it.each([
    ['prospection coupee', { settings: async () => ({ enabled: false, sireneKey: 'cle' }) }, 'disabled'],
    ['sans cle', { settings: async () => ({ enabled: true, sireneKey: null }) }, 'no_key'],
    ['aucun departement saisi', { departments: async () => [] }, 'nothing_left'],
    ['tous deja lus', { doneDepartments: async () => new Set(['10', '33']) }, 'nothing_left'],
    ['un autre deja lu aujourd hui', { doneDaysSince: async () => new Set(['2026-12-30']) }, 'done_today'],
  ] satisfies Array<[string, Partial<EstablishedDeps>, string]>)('ne lit rien : %s', async (_what, overrides, reason) => {
    const { deps, readEstablished, startCollection } = setUp(overrides)
    expect(await collectEstablished(deps)).toEqual({ status: 'off', reason })
    expect(readEstablished).not.toHaveBeenCalled()
    expect(startCollection).not.toHaveBeenCalled()
  })

  it('lit le suivant de la liste, par les memes regles d entree et la liste d opposition', async () => {
    const kept = firm('919100001')
    const { deps, readEstablished, saveCompanies, startCollection, finishCollection } = setUp({ opposedSirens: async () => new Set(['919100003']) })
    readEstablished.mockResolvedValue([kept, firm('919100002', { legalCategory: '1000' }), firm('919100003'), firm('919100004', { diffusion: 'P' })])

    expect(await collectEstablished(deps)).toMatchObject({ status: 'ran', department: '33', outcome: { status: 'done' } })
    expect(startCollection).toHaveBeenCalledWith('2026-12-30', '33')
    // Plus jeune que 90 jours : c'est l'affaire de la collecte du jour.
    expect(readEstablished).toHaveBeenCalledWith('33', '2026-10-01', 'cle')
    expect(saveCompanies).toHaveBeenCalledWith([kept])
    expect(finishCollection).toHaveBeenCalledWith('2026-12-30', { read: 4, kept: 1, excluded: { personne_physique: 1, opposition: 1, diffusion_partielle: 1 } })
  })

  it('un echec se note, sans rien enregistrer : le departement reste a lire', async () => {
    const { deps, readEstablished, saveCompanies, finishCollection, failCollection } = setUp()
    readEstablished.mockRejectedValue(new SireneUnavailableError('quota dépassé', 'quota'))
    expect(await collectEstablished(deps)).toMatchObject({ status: 'ran', department: '33', outcome: { status: 'failed' } })
    expect(failCollection).toHaveBeenCalledWith('2026-12-30', 'quota dépassé')
    expect(saveCompanies).not.toHaveBeenCalled()
    expect(finishCollection).not.toHaveBeenCalled()
  })
})
