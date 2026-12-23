// The real exports of the M0 trial (22/12/2026), cut to their first rows:
// « couvreur » on France, the SEO agency of Troyes, and the madrasa campaign
// Google Ads gave nothing for.

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MAX_IDEAS, PlannerExportError, decodeExport, parsePlannerExport } from './planner-export.ts'

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)))

/** The same file Google would write, built by hand: UTF-16LE, BOM, tabs. */
function exportOf(rows: string[][], header = ['Keyword', 'Currency', 'Avg. monthly searches', 'Competition']): Uint8Array {
  const text = ['Keyword Stats 2026-12-23', '1 décembre 2025 - 30 novembre 2026', header.join('\t'), ...rows.map((row) => row.join('\t'))].join('\n')
  const body = Buffer.from(text, 'utf16le')
  return new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xfe]), body]))
}

describe('parsePlannerExport — the trial files', () => {
  it('reads every idea of the couvreur export, with its range and metrics', () => {
    const { mode, ideas } = parsePlannerExport(fixture('couvreur-france.csv'))
    expect(mode).toBe('ranges')
    expect(ideas).toHaveLength(120)
    expect(ideas[0]).toEqual({
      keyword: 'couvreur',
      volumeLow: 10_000,
      volumeHigh: 100_000,
      trend3m: 0,
      trendYoy: 0,
      competition: 'medium',
      competitionIndex: 44,
      bidLow: 2.71,
      bidHigh: 10.32,
    })
    expect(ideas[1]).toMatchObject({ keyword: 'réparation toiture', volumeLow: 1_000, volumeHigh: 10_000, trendYoy: 900, competition: 'high' })

    const byFigure = (low: number) => ideas.filter((idea) => idea.volumeLow === low).length
    expect([byFigure(0), byFigure(10), byFigure(100), byFigure(1_000), byFigure(10_000)]).toEqual([1, 24, 52, 40, 3])
    // Missing cells stay missing, never 0.
    expect(ideas.filter((idea) => idea.competitionIndex === null)).toHaveLength(4)
    expect(ideas.filter((idea) => idea.bidHigh === null)).toHaveLength(10)
  })

  it('reads « ∞ » as no trend, and the competition Google does not know', () => {
    const { ideas } = parsePlannerExport(fixture('seo-troyes.csv'))
    expect(ideas[0]).toMatchObject({ keyword: 'agence seo', volumeLow: 10, volumeHigh: 100, competition: 'medium', competitionIndex: 43 })
    expect(ideas[1]).toMatchObject({ keyword: 'référencement site internet', trend3m: null, trendYoy: null, competition: 'high' })
    expect(ideas.some((idea) => idea.competition === 'unknown')).toBe(true)
  })

  it('keeps the ideas Google gave no volume for, without inventing one', () => {
    const { ideas } = parsePlannerExport(fixture('madrasa.csv'))
    expect(ideas).toEqual([
      expect.objectContaining({ keyword: 'logiciel mosquée', volumeLow: null, volumeHigh: null, trend3m: null, competition: 'unknown' }),
      expect.objectContaining({ keyword: 'gestion madrasa', volumeLow: null, volumeHigh: null }),
    ])
  })
})

describe('parsePlannerExport — what Google may also write', () => {
  it('keeps an exact figure as equal bounds', () => {
    const { mode, ideas } = parsePlannerExport(exportOf([['plombier troyes', 'EUR', '320', 'Élevé'], ['plombier', 'EUR', '50', 'Moyen']]))
    expect(mode).toBe('exact')
    expect(ideas.map((idea) => [idea.volumeLow, idea.volumeHigh])).toEqual([[320, 320], [50, 50]])
  })

  it('reads French headers and English competition labels', () => {
    const header = ['Mot clé', 'Devise', 'Nombre moyen de recherches mensuelles', 'Concurrence', 'Concurrence (valeur indexée)']
    const { ideas } = parsePlannerExport(exportOf([['couvreur', 'EUR', '5 000', 'High', '70']], header))
    expect(ideas[0]).toMatchObject({ keyword: 'couvreur', volumeLow: 1_000, volumeHigh: 10_000, competition: 'high', competitionIndex: 70 })
  })

  it('reads a UTF-8 file too', () => {
    const text = 'Keyword\tAvg. monthly searches\ncouvreur\t500\n'
    expect(parsePlannerExport(new TextEncoder().encode(text)).ideas[0]).toMatchObject({ keyword: 'couvreur', volumeLow: 100 })
  })

  it('caps the number of ideas', () => {
    const rows = Array.from({ length: MAX_IDEAS + 5 }, (_, index) => [`idee ${index}`, 'EUR', '50', 'Faible'])
    expect(parsePlannerExport(exportOf(rows)).ideas).toHaveLength(MAX_IDEAS)
  })

  it('refuses a file that is not an export', () => {
    expect(() => parsePlannerExport(new TextEncoder().encode('<html>Erreur</html>'))).toThrow(PlannerExportError)
  })

  it('decodes the BOM of either byte order', () => {
    expect(decodeExport(new Uint8Array([0xfe, 0xff, 0x00, 0x41]))).toBe('A')
    expect(decodeExport(new Uint8Array([0xff, 0xfe, 0x41, 0x00]))).toBe('A')
  })
})
