import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SegmentFigures } from '@/src/core/domain/leads/tracking'
import { autoValidate, guardSegments, type SegmentRow } from './tracking'

const FIGURES: SegmentFigures = { companies: 200, withEmail: 60, sent: 40, viewed: 10, replied: 4, clients: 1, complaints: 0, bounced: 0 }

function segment(overrides: Partial<SegmentRow> = {}): SegmentRow {
  return {
    activityGroup: 'btp',
    region: '44',
    figures: FIGURES,
    autoSince: '2026-12-01T09:00:00Z',
    eligible: true,
    trouble: null,
    ...overrides,
  }
}

describe('guardSegments (SUIV-3)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('sends back to the operator the segments whose figures went wrong, and only those', async () => {
    const stop = vi.fn(async () => true)
    const stopped = await guardSegments({
      openSegments: async () => [
        segment(),
        segment({ region: '11', trouble: 'complaints', figures: { ...FIGURES, complaints: 1 } }),
        segment({ activityGroup: 'commerce', trouble: 'bounces' }),
      ],
      stop,
    })
    expect(stopped).toEqual([
      { activityGroup: 'btp', region: '11', reason: 'complaints' },
      { activityGroup: 'commerce', region: '44', reason: 'bounces' },
    ])
    expect(stop).toHaveBeenCalledWith('btp', '11', 'complaints', { ...FIGURES, complaints: 1 })
  })

  it('counts nothing a concurrent gesture already stopped', async () => {
    const stopped = await guardSegments({
      openSegments: async () => [segment({ trouble: 'complaints' })],
      stop: async () => false,
    })
    expect(stopped).toEqual([])
  })
})

describe('autoValidate (SUIV-3)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('validates what the segments hold, as the operator would, and says what it could not', async () => {
    const outcomes = {
      a: { kind: 'done', status: 'validated' },
      b: { kind: 'problem', message: 'l’audit du site manque' },
      c: { kind: 'changed' },
    } as const
    const validate = vi.fn(async (id: string) => outcomes[id as keyof typeof outcomes])
    expect(await autoValidate({ ready: async () => ['a', 'b', 'c'], validate })).toEqual({ validated: 1, refused: 1 })
    expect(validate).toHaveBeenCalledTimes(3)
    const logged = vi.mocked(console.warn).mock.calls.flat().join(' ')
    expect(logged).toContain('message b')
    expect(logged).not.toContain('@')
  })

  it('asks for a bounded batch', async () => {
    const ready = vi.fn(async () => [])
    await autoValidate({ ready, validate: async () => ({ kind: 'changed' }) })
    expect(ready).toHaveBeenCalledWith(100)
  })
})
