// ─────────────────────────────────────────────────────────────────────────────
// The towns a keyword names (M4)
// docs/cadrage-mots-cles.md § 3 (MOT), ADS-7
// ─────────────────────────────────────────────────────────────────────────────
//
// Volumes are read on France: the local goes through the keyword itself, so
// everything local — which subject a keyword belongs to, what it is worth —
// depends on reading the town in it. People do not type the full name:
// « couvreur chalons » is Châlons-en-Champagne, and « haute marne » is not
// « marne ».

import { normalizeKeyword } from './planner'

export interface Town {
  /** The full name, normalised: « chalons en champagne ». */
  name: string
  /** What people type for it, the full name included. */
  forms: string[]
}

/** « chalons en champagne » is typed « chalons »: the part before the preposition, when it is long enough to be a name. */
const SHORT_FORM = /^(\S{5,}) (?:en|sur|sous|les) /

export function townsOf(names: readonly string[]): Town[] {
  const towns = new Map<string, Town>()
  for (const raw of names) {
    const name = normalizeKeyword(raw)
    if (!name || towns.has(name)) continue
    const short = SHORT_FORM.exec(name)?.[1]
    towns.set(name, { name, forms: short ? [name, short] : [name] })
  }
  return [...towns.values()]
}

/** Every form of every town, for the helpers that take plain city names. */
export function townForms(towns: readonly Town[]): string[] {
  return towns.flatMap((town) => town.forms)
}

export interface TownReading {
  /** Full names of the towns named, sorted. */
  towns: readonly string[]
  /** The keyword without them, normalised. */
  rest: string
}

interface Zone {
  forms: ReadonlyArray<{ form: string; name: string }>
  readings: Map<string, TownReading>
}

/** What was read of each list of towns: a research reads the same few thousand texts, over a hundred towns, at every step. */
const zones = new WeakMap<readonly Town[], Zone>()

function zoneOf(towns: readonly Town[]): Zone {
  const known = zones.get(towns)
  if (known) return known
  const forms = towns
    .flatMap((town) => town.forms.map((form) => ({ form, name: town.name })))
    .sort((a, b) => b.form.length - a.form.length)
  const zone: Zone = { forms, readings: new Map() }
  zones.set(towns, zone)
  return zone
}

/** The longest forms first, each one consumed: « haute marne » never also reads « marne ». */
export function readTowns(keyword: string, towns: readonly Town[]): TownReading {
  const zone = zoneOf(towns)
  const known = zone.readings.get(keyword)
  if (known) return known
  const reading = readForms(keyword, zone.forms)
  zone.readings.set(keyword, reading)
  return reading
}

function readForms(keyword: string, forms: Zone['forms']): TownReading {
  const named = new Set<string>()
  let text = ` ${normalizeKeyword(keyword)} `
  for (const { form, name } of forms) {
    const needle = ` ${form} `
    while (text.includes(needle)) {
      named.add(name)
      text = text.replace(needle, ' ')
    }
  }
  return { towns: [...named].sort(), rest: text.trim() }
}
