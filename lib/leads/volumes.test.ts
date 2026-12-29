import { describe, expect, it, vi } from 'vitest'
import { MAX_PENDING_RUNS, MAX_PLANNER_SEEDS } from '@/src/core/domain/keywords/planner'
import { askVolumes, type VolumesDeps } from './volumes'

const SEARCHES = [
  { searchKey: 'expert comptable troyes', query: 'expert-comptable Troyes' },
  { searchKey: 'plombier brest', query: 'plombier Brest' },
]

function setUp(overrides: Partial<VolumesDeps> = {}) {
  const enqueue = vi.fn<VolumesDeps['enqueue']>(async () => {})
  const markAsked = vi.fn<VolumesDeps['markAsked']>(async () => {})
  const volumesDue = vi.fn<VolumesDeps['volumesDue']>(async () => SEARCHES)
  const deps: VolumesDeps = {
    settings: async () => ({ enabled: true, sireneKey: 'cle' }),
    hasPlanner: () => true,
    pendingRuns: async () => 0,
    volumesDue,
    enqueue,
    markAsked,
    // 0 h 30 le 31 a Paris, encore le 30 en temps universel.
    now: () => new Date('2026-12-30T23:30:00Z'),
    ...overrides,
  }
  return { deps, enqueue, markAsked, volumesDue }
}

describe('askVolumes (P9d)', () => {
  it('demande toutes les recherches du jour en une fois, puis le note', async () => {
    const { deps, enqueue, markAsked, volumesDue } = setUp()
    expect(await askVolumes(deps)).toEqual({ status: 'done', asked: 2 })
    expect(volumesDue).toHaveBeenCalledWith('2026-12-31', MAX_PLANNER_SEEDS)
    expect(enqueue.mock.calls).toEqual([[['expert-comptable Troyes', 'plombier Brest']]])
    expect(markAsked.mock.calls).toEqual([[['expert comptable troyes', 'plombier brest'], '2026-12-31']])
  })

  it.each([
    ['prospection coupee', { settings: async () => ({ enabled: false, sireneKey: 'cle' }) }],
    ['sans cle Sirene', { settings: async () => ({ enabled: true, sireneKey: null }) }],
    ['sans Chrome', { hasPlanner: () => false }],
  ])('%s : ne demande rien', async (_what, overrides) => {
    const { deps, enqueue, volumesDue } = setUp(overrides)
    expect(await askVolumes(deps)).toEqual({ status: 'off' })
    expect(volumesDue).not.toHaveBeenCalled()
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('rien a demander, ou une file deja pleine : aucune recherche de plus', async () => {
    const none = setUp({ volumesDue: async () => [] })
    const full = setUp({ pendingRuns: async () => MAX_PENDING_RUNS })
    for (const { deps, enqueue, markAsked } of [none, full]) {
      expect(await askVolumes(deps)).toEqual({ status: 'done', asked: 0 })
      expect(enqueue).not.toHaveBeenCalled()
      expect(markAsked).not.toHaveBeenCalled()
    }
  })

  it('une demande refusee n est pas notee, et se dit', async () => {
    const { deps, markAsked } = setUp({
      enqueue: async () => {
        throw new Error('mise en file refusée')
      },
    })
    expect(await askVolumes(deps)).toEqual({ status: 'failed', message: 'mise en file refusée' })
    expect(markAsked).not.toHaveBeenCalled()
  })
})
