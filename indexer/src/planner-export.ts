// ─────────────────────────────────────────────────────────────────────────────
// The Keyword Planner's export, read — pure (M3, ADS-3)
// SEO Engine indexer - « Keyword Stats <date>.csv » → keyword ideas with their metrics.
// ─────────────────────────────────────────────────────────────────────────────
//
// A file reads reliably; a Google screen changes shape. What the M0 trial
// (22/12/2026) found in the export, and what this reader therefore expects:
//
//   - UTF-16 little-endian with a BOM, tab-separated, two title lines (the
//     file name, the date range), then the header row;
//   - headers in English and French mixed (« Avg. monthly searches » next to
//     « Variation sur trois mois »): each column is found by its name, in
//     either language, never by its position;
//   - French numbers: « "2,71" » in quotes, « 900% », « ∞ », « -- »;
//   - while the account has no running campaign, Google gives a range, and the
//     export writes one round figure for it: 0 (0 – 10), 50 (10 – 100), 500
//     (100 – 1 k), 5 000, 50 000… Those are read back as the range they stand
//     for; an exact figure keeps its bounds equal.

export type Competition = 'low' | 'medium' | 'high' | 'unknown'

export interface KeywordIdea {
  keyword: string
  /** Monthly searches, as bounds: equal when Google gave an exact figure, null when it gave none. */
  volumeLow: number | null
  volumeHigh: number | null
  /** Percent change over three months and over a year; null for « -- » and « ∞ ». */
  trend3m: number | null
  trendYoy: number | null
  competition: Competition | null
  /** 0 to 100. */
  competitionIndex: number | null
  /** Top of page bid, in the account's currency. */
  bidLow: number | null
  bidHigh: number | null
}

export interface PlannerExport {
  /** 'ranges' when every volume is one of Google's round figures for a range. */
  mode: 'ranges' | 'exact'
  ideas: KeywordIdea[]
}

export class PlannerExportError extends Error {}

/** The most ideas kept: a broad seed returns about 1 600, and the answer travels as JSON. */
export const MAX_IDEAS = 3_000

/** Google's round figure for a range, and the range it stands for. */
const RANGES: ReadonlyArray<readonly [figure: number, low: number, high: number]> = [
  [0, 0, 10],
  [50, 10, 100],
  [500, 100, 1_000],
  [5_000, 1_000, 10_000],
  [50_000, 10_000, 100_000],
  [500_000, 100_000, 1_000_000],
  [5_000_000, 1_000_000, 10_000_000],
]

type Column = Exclude<keyof KeywordIdea, 'volumeLow' | 'volumeHigh'> | 'volume'

/** Each column by its header, English or French, accents and case aside. */
const HEADERS: ReadonlyArray<readonly [Column, RegExp]> = [
  ['keyword', /^(keyword|mot cle)$/],
  ['volume', /^(avg monthly searches|nombre moyen de recherches mensuelles|recherches mensuelles moyennes)$/],
  ['trend3m', /^(three month change|variation sur trois mois|evolution sur trois mois)$/],
  ['trendYoy', /^(yoy change|variation yoy|variation sur un an|evolution sur un an)$/],
  ['competitionIndex', /^(competition|concurrence) indexed value$|^(concurrence|competition) valeur indexee$/],
  ['competition', /^(competition|concurrence)$/],
  ['bidLow', /^(top of page bid low range|enchere en haut de page plage basse)$/],
  ['bidHigh', /^(top of page bid high range|enchere en haut de page plage haute)$/],
]

const COMPETITION: Readonly<Record<string, Competition>> = {
  low: 'low', faible: 'low',
  medium: 'medium', moyen: 'medium', moyenne: 'medium',
  high: 'high', eleve: 'high', elevee: 'high',
  unknown: 'unknown', inconnu: 'unknown', inconnue: 'unknown',
}

export function parsePlannerExport(bytes: Uint8Array): PlannerExport {
  const lines = decodeExport(bytes).split(/\r?\n/)
  const headerAt = lines.findIndex((line) => splitRow(line).some((cell) => columnOf(cell) === 'keyword'))
  if (headerAt === -1) throw new PlannerExportError('Export du planificateur illisible : aucune colonne « Keyword ».')

  const columns = new Map<Column, number>()
  splitRow(lines[headerAt]).forEach((cell, index) => {
    const column = columnOf(cell)
    if (column && !columns.has(column)) columns.set(column, index)
  })

  const rows = lines
    .slice(headerAt + 1)
    .map(splitRow)
    .filter((cells) => (cells[columns.get('keyword') ?? 0] ?? '').trim() !== '')
    .slice(0, MAX_IDEAS)
  const cell = (cells: string[], column: Column) => {
    const index = columns.get(column)
    return index === undefined ? '' : (cells[index] ?? '').trim()
  }

  const volumes = rows.map((cells) => parseNumber(cell(cells, 'volume')))
  const known = volumes.filter((volume): volume is number => volume !== null)
  const mode = known.every((volume) => RANGES.some(([figure]) => figure === volume)) ? 'ranges' : 'exact'

  const ideas = rows.map((cells, index): KeywordIdea => {
    const [volumeLow, volumeHigh] = boundsOf(volumes[index], mode)
    const index100 = parseNumber(cell(cells, 'competitionIndex'))
    return {
      keyword: cell(cells, 'keyword').normalize('NFC'),
      volumeLow,
      volumeHigh,
      trend3m: parsePercent(cell(cells, 'trend3m')),
      trendYoy: parsePercent(cell(cells, 'trendYoy')),
      competition: COMPETITION[fold(cell(cells, 'competition'))] ?? null,
      competitionIndex: index100 === null ? null : Math.round(Math.min(100, Math.max(0, index100))),
      bidLow: parseNumber(cell(cells, 'bidLow')),
      bidHigh: parseNumber(cell(cells, 'bidHigh')),
    }
  })

  return { mode, ideas }
}

/** UTF-16 with its BOM, as Google writes it; UTF-8 otherwise. */
export function decodeExport(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  return new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '')
}

function boundsOf(volume: number | null, mode: PlannerExport['mode']): [number | null, number | null] {
  if (volume === null) return [null, null]
  if (mode === 'exact') return [volume, volume]
  const range = RANGES.find(([figure]) => figure === volume)
  return range ? [range[1], range[2]] : [volume, volume]
}

/** One tab-separated row; quotes around a field (« "2,71" ») taken off. */
function splitRow(line: string): string[] {
  return line.split('\t').map((field) => {
    const trimmed = field.trim()
    return trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')
      ? trimmed.slice(1, -1).replace(/""/g, '"')
      : trimmed
  })
}

function columnOf(header: string): Column | null {
  const name = fold(header)
  return HEADERS.find(([, pattern]) => pattern.test(name))?.[0] ?? null
}

/** Lowercase, no accents, punctuation as spaces: « Avg. monthly searches » → « avg monthly searches ». */
function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** « 50 000 », « 1,59 », « 2.40 »; null for an empty cell or « -- ». */
function parseNumber(raw: string): number | null {
  const compact = raw.replace(/[\s  ]/g, '').replace(',', '.')
  if (!/^-?\d+(\.\d+)?$/.test(compact)) return null
  return Number(compact)
}

/** « 900% », « -100% », « +5,5 % »; null for « ∞ », « -- » or an empty cell. */
function parsePercent(raw: string): number | null {
  const match = raw.replace(/[\s  ]/g, '').replace('−', '-').match(/^([+-]?\d+(?:[.,]\d+)?)%$/)
  return match ? Number(match[1].replace(',', '.')) : null
}
