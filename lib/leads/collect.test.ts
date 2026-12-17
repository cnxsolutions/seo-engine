import { describe, expect, it, vi } from 'vitest'
import { SireneUnavailableError } from '@/src/adapters/leads/sirene'
import type { CreatedCompany } from '@/src/core/domain/leads/intake'
import { collectCreations, type CollectDeps } from './collect'

// The run of the 17/12 at 11:00 in Paris.
const NOW = new Date('2026-12-17T10:00:00Z')

function company(siren: string, overrides: Partial<CreatedCompany> = {}): CreatedCompany {
  return {
    siren,
    siret: `${siren}00017`,
    name: `ENTREPRISE ${siren}`,
    legalCategory: '5499',
    activity: '43.22A',
    activityNomenclature: 'NAFRev2',
    diffusion: 'O',
    administrativeState: 'A',
    createdOn: '2026-12-10',
    address: { street: null, postalCode: '10000', city: 'TROYES', cityCode: '10387' },
    ...overrides,
  }
}

interface Stub extends CollectDeps {
  saved: CreatedCompany[][]
  finished: Array<[string, unknown]>
  failed: Array<[string, string]>
  started: string[]
  read: string[]
}

function stub(overrides: Partial<CollectDeps> = {}, done: string[] = []): Stub {
  const stubbed: Stub = {
    saved: [],
    finished: [],
    failed: [],
    started: [],
    read: [],
    settings: async () => ({ enabled: true, sireneKey: 'cle-sirene' }),
    readCreations: async (day) => {
      stubbed.read.push(day)
      return []
    },
    opposedSirens: async () => new Set(),
    saveCompanies: async (companies) => {
      stubbed.saved.push([...companies])
    },
    doneDaysSince: async () => new Set(done),
    startCollection: async (day) => {
      stubbed.started.push(day)
    },
    finishCollection: async (day, summary) => {
      stubbed.finished.push([day, summary])
    },
    failCollection: async (day, message) => {
      stubbed.failed.push([day, message])
    },
    now: () => NOW,
    ...overrides,
  }
  return stubbed
}

const WEEK_BUT_YESTERDAY = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15']

describe('collectCreations — l interrupteur', () => {
  it('ne lit rien quand la collecte est coupee, ni sans cle Sirene', async () => {
    const off = stub({ settings: async () => ({ enabled: false, sireneKey: 'cle-sirene' }) })
    expect(await collectCreations(off)).toEqual({ status: 'off', reason: 'disabled' })
    expect(off.read).toEqual([])

    const noKey = stub({ settings: async () => ({ enabled: true, sireneKey: null }) })
    expect(await collectCreations(noKey)).toEqual({ status: 'off', reason: 'no_key' })
    expect(noKey.read).toEqual([])
  })
})

describe('collectCreations — une journee', () => {
  it('garde ce que les regles acceptent, compte le reste par motif, et enregistre la journee', async () => {
    const given = stub(
      {
        readCreations: async () => [
          company('912345675'),
          company('912345683', { legalCategory: '1000', name: null }),
          company('912345691', { diffusion: 'P' }),
          company('912345709'),
        ],
        opposedSirens: async (sirens) => new Set(sirens.filter((siren) => siren === '912345709')),
      },
      WEEK_BUT_YESTERDAY,
    )

    const outcome = await collectCreations(given)

    const summary = { read: 4, kept: 1, excluded: { personne_physique: 1, diffusion_partielle: 1, opposition: 1 } }
    expect(outcome).toEqual({ status: 'ran', days: [{ day: '2026-12-16', status: 'done', summary }] })
    expect(given.saved).toEqual([[company('912345675')]])
    expect(given.started).toEqual(['2026-12-16'])
    expect(given.finished).toEqual([['2026-12-16', summary]])
  })

  it('verifie la liste d opposition en une fois pour toute la journee', async () => {
    const opposedSirens = vi.fn(async () => new Set<string>())
    const given = stub({ readCreations: async () => [company('912345675'), company('912345683')], opposedSirens }, WEEK_BUT_YESTERDAY)
    await collectCreations(given)
    expect(opposedSirens).toHaveBeenCalledTimes(1)
    expect(opposedSirens).toHaveBeenCalledWith(['912345675', '912345683'])
  })

  it('enregistre une journee sans creation comme faite, a zero', async () => {
    const given = stub({}, WEEK_BUT_YESTERDAY)
    expect(await collectCreations(given)).toEqual({
      status: 'ran',
      days: [{ day: '2026-12-16', status: 'done', summary: { read: 0, kept: 0, excluded: {} } }],
    })
  })
})

describe('collectCreations — rattrapage et pannes', () => {
  it('rattrape les jours manques de la semaine, du plus ancien au plus recent', async () => {
    const given = stub({}, ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'])
    await collectCreations(given)
    expect(given.read).toEqual(['2026-12-14', '2026-12-15', '2026-12-16'])
  })

  it('ne relit pas un jour deja fait', async () => {
    const given = stub({}, [...WEEK_BUT_YESTERDAY, '2026-12-16'])
    expect(await collectCreations(given)).toEqual({ status: 'ran', days: [] })
    expect(given.read).toEqual([])
  })

  it('marque en echec un jour que Sirene ne rend pas, et passe au suivant', async () => {
    const given = stub(
      {
        readCreations: async (day) => {
          given.read.push(day)
          if (day === '2026-12-15') throw new SireneUnavailableError('Sirene a répondu 503', 'status')
          return [company('912345675')]
        },
      },
      ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'],
    )

    const outcome = await collectCreations(given)

    expect(outcome.status === 'ran' && outcome.days.map((day) => day.status)).toEqual(['failed', 'done'])
    expect(given.failed).toEqual([['2026-12-15', 'Sirene a répondu 503']])
    expect(given.saved).toEqual([[company('912345675')]])
  })

  it('s arrete au premier refus de la cle ou du quota, sans depenser le quota sur les jours suivants', async () => {
    const given = stub({
      readCreations: async (day) => {
        given.read.push(day)
        throw new SireneUnavailableError('clé refusée par l’Insee (401)', 'auth')
      },
    })

    const outcome = await collectCreations(given)

    expect(given.read).toEqual(['2026-12-10'])
    expect(outcome).toEqual({
      status: 'ran',
      days: [{ day: '2026-12-10', status: 'failed', message: 'clé refusée par l’Insee (401)', stopsRun: true }],
    })
  })

  it('n enregistre rien quand l ecriture des entreprises echoue, et le dit', async () => {
    const given = stub(
      {
        readCreations: async () => [company('912345675')],
        saveCompanies: async () => {
          throw new Error('entreprises non enregistrées : connexion perdue')
        },
      },
      WEEK_BUT_YESTERDAY,
    )
    const outcome = await collectCreations(given)
    expect(outcome.status === 'ran' && outcome.days[0]).toMatchObject({ status: 'failed', stopsRun: false })
    expect(given.finished).toEqual([])
    expect(given.failed).toEqual([['2026-12-16', 'entreprises non enregistrées : connexion perdue']])
  })
})
