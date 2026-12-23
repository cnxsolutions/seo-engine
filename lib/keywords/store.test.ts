import { describe, expect, it } from 'vitest'
import type { KeywordMetrics } from '@/src/core/domain/keywords/planner'
import { metricsRows } from './store'

const NOW = new Date('2026-12-23T10:30:00Z')

function idea(keyword: string, volumeLow: number | null = 100): KeywordMetrics {
  return {
    keyword, volumeLow, volumeHigh: volumeLow === null ? null : volumeLow * 10, trend3m: null, trendYoy: null,
    competition: null, competitionIndex: null, bidLow: null, bidHigh: null,
  }
}

describe('metricsRows', () => {
  it('une ligne par mot-cle normalise : Postgres refuse un upsert qui touche deux fois la meme', () => {
    const rows = metricsRows([idea('Réparation  toiture'), idea('reparation toiture', 1000), idea('couvreur')], NOW)
    expect(rows.map((row) => row.keyword_normalized)).toEqual(['reparation toiture', 'couvreur'])
    // The first one Google gave is kept, with its own wording.
    expect(rows[0]).toMatchObject({ keyword: 'Réparation  toiture', volume_low: 100, zone: 'FR', language: 'fr', fetched_at: NOW.toISOString() })
  })

  it('ecarte un mot-cle vide une fois normalise, garde un volume absent', () => {
    const rows = metricsRows([idea('!!!'), idea('madrasa', null)], NOW)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ keyword_normalized: 'madrasa', volume_low: null, volume_high: null })
  })
})
