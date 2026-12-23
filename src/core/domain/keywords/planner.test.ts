import { describe, expect, it } from 'vitest'
import {
  MAX_PLANNER_SEEDS,
  PLANNER_RUNS_PER_DAY,
  isFresh,
  normalizeKeyword,
  runsLeftToday,
  seedBatches,
  stopsTheSession,
} from './planner'

describe('normalizeKeyword', () => {
  it('reads the same keyword whatever its case, accents or punctuation', () => {
    expect(normalizeKeyword('  Réparation   toiture ')).toBe('reparation toiture')
    expect(normalizeKeyword("Démoussage d'une toiture")).toBe('demoussage d une toiture')
  })
})

describe('seedBatches', () => {
  it('drops duplicates and cuts the list in batches the tool accepts', () => {
    const keywords = [...Array.from({ length: 23 }, (_, index) => `mot ${index}`), 'Mot 3', '  ', 'mot   4']
    const batches = seedBatches(keywords)
    expect(batches.map((batch) => batch.length)).toEqual([MAX_PLANNER_SEEDS, MAX_PLANNER_SEEDS, 3])
    expect(batches.flat()).not.toContain('Mot 3')
  })

  it('is empty for an empty list', () => {
    expect(seedBatches([])).toEqual([])
  })
})

describe('isFresh', () => {
  const now = new Date('2026-12-23T10:00:00Z')
  it('keeps a volume a month', () => {
    expect(isFresh('2026-11-25T10:00:00Z', now)).toBe(true)
    expect(isFresh('2026-11-23T09:00:00Z', now)).toBe(false)
  })
})

describe('runsLeftToday', () => {
  it('counts the searches of the Paris day only', () => {
    const now = new Date('2026-12-23T22:30:00Z') // 23 h 30 à Paris
    const today = ['2026-12-23T08:00:00Z', '2026-12-23T22:10:00Z']
    const yesterday = ['2026-12-22T22:59:00Z'] // 23 h 59 le 22 à Paris
    expect(runsLeftToday([...today, ...yesterday], now)).toBe(PLANNER_RUNS_PER_DAY - 2)
  })

  it('never goes below zero', () => {
    const now = new Date('2026-12-23T12:00:00Z')
    expect(runsLeftToday(Array.from({ length: 9 }, () => '2026-12-23T09:00:00Z'), now)).toBe(0)
  })
})

describe('stopsTheSession', () => {
  it('stops on a lost session or a challenge, not on a failure', () => {
    expect(stopsTheSession('login_required')).toBe(true)
    expect(stopsTheSession('challenge')).toBe(true)
    expect(stopsTheSession('failed')).toBe(false)
    expect(stopsTheSession('ok')).toBe(false)
  })
})
