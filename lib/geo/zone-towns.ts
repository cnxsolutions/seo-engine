// ─────────────────────────────────────────────────────────────────────────────
// The towns of a local campaign's zone, beyond the ones typed in its form (M4)
// SEO Engine - « couvreur épernay » is in the Marne: a town the business serves.
// ─────────────────────────────────────────────────────────────────────────────
//
// The form lists a few communes, the offer sheet says « Marne, Aube, Haute-
// Marne ». Google answers with the towns of these departments: read as « no
// town named », « couvreur epernay » would be a nationwide search worth little.
// The towns of MIN_TOWN_POPULATION and more are read from the official
// referential (geo.api.gouv.fr, no key); a hamlet is not searched, and its name
// is too often a common word.
//
// Never throws: without the referential, the towns are the ones typed, and the
// answer says it is incomplete.

import { communeKey, campaignDepartments, resolveCommuneDepartments } from '@/lib/geo/departments'
import { isNationalCampaign, isNationalMarker, targetCommunes } from '@/lib/geo/scope'

const GEO_API = 'https://geo.api.gouv.fr'
const LOOKUP_TIMEOUT_MS = 8_000

export const MIN_TOWN_POPULATION = 2_000

interface ZoneCampaign {
  communes?: readonly string[] | null
  department?: string | null
}

/** The places the campaign and its offer sheet name: communes first, then the sheet's zones, « France » left out. */
export function namedPlaces(campaign: ZoneCampaign, offerAreas: readonly string[]): string[] {
  if (isNationalCampaign(campaign)) return []
  const seen = new Set<string>()
  return [...targetCommunes(campaign.communes), ...offerAreas, campaign.department ?? '']
    .map((place) => place.trim())
    .filter((place) => {
      const key = communeKey(place)
      if (!key || isNationalMarker(place) || seen.has(key)) return false
      seen.add(key)
      return true
    })
}

export interface ZoneTowns {
  /** The named places, then the towns of every department among them. */
  names: string[]
  /** Those a page can be written for: a commune, never « Marne » or « Grand Est ». */
  cities: string[]
  /** False when the referential did not answer for the whole zone. */
  complete: boolean
}

export async function zoneTowns(campaign: ZoneCampaign, offerAreas: readonly string[]): Promise<ZoneTowns> {
  const places = namedPlaces(campaign, offerAreas)
  if (places.length === 0) return { names: [], cities: [], complete: true }

  const [departments, resolved] = await Promise.all([listDepartments(), resolveCommuneDepartments(campaign)])
  // « Vienne » typed among the communes is the town of Isère, not the department around Poitiers.
  const communes = new Set(targetCommunes(campaign.communes).map(communeKey))
  const areas = offerAreas.map(communeKey).filter((area) => !communes.has(area))
  const named = new Set([...areas, communeKey(campaign.department ?? ''), ...campaignDepartments(campaign, resolved).map(communeKey)])
  const codes = (departments ?? []).filter((department) => named.has(communeKey(department.nom))).map((department) => department.code)
  const towns = await Promise.all(codes.map(listTowns))

  const listed = towns.flatMap((names) => names ?? [])
  return {
    names: distinctPlaces([...places, ...listed]),
    cities: distinctPlaces([...targetCommunes(campaign.communes), ...listed]),
    complete: departments !== null && towns.every((names) => names !== null),
  }
}

/** Each place once, under its first spelling. */
function distinctPlaces(names: readonly string[]): string[] {
  const seen = new Map<string, string>()
  for (const name of names) if (!seen.has(communeKey(name))) seen.set(communeKey(name), name)
  return [...seen.values()]
}

interface Department {
  nom: string
  code: string
}

async function listDepartments(): Promise<Department[] | null> {
  const body = await askGeoApi('/departements?fields=nom,code')
  return body && body.flatMap((entry) => {
    const { nom, code } = entry as Partial<Department>
    return typeof nom === 'string' && typeof code === 'string' ? [{ nom, code }] : []
  })
}

async function listTowns(code: string): Promise<string[] | null> {
  const body = await askGeoApi(`/departements/${encodeURIComponent(code)}/communes?fields=nom,population`)
  return body && body.flatMap((entry) => {
    const { nom, population } = entry as { nom?: unknown; population?: unknown }
    return typeof nom === 'string' && typeof population === 'number' && population >= MIN_TOWN_POPULATION ? [nom] : []
  })
}

/** Null when the referential did not answer. */
async function askGeoApi(path: string): Promise<object[] | null> {
  try {
    const res = await fetch(`${GEO_API}${path}`, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const body: unknown = await res.json()
    if (!Array.isArray(body)) throw new Error('réponse inattendue')
    return body.filter((entry): entry is object => typeof entry === 'object' && entry !== null)
  } catch (error) {
    console.warn(`[geo] communes de la zone illisibles (${path}) : ${error instanceof Error ? error.message : String(error)}`)
    return null
  }
}
