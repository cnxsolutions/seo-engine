// ─────────────────────────────────────────────────────────────────────────────
// The department of each commune of a campaign
// SEO Engine - « Reims (Marne) », never « Reims (Aube) »
// ─────────────────────────────────────────────────────────────────────────────
//
// A campaign carries ONE department, typed in the form, and every page used to
// inherit it. A campaign over Troyes, Reims and Sens therefore wrote « Reims
// (Aube) » into the generation prompt, the department into a Reims slug, and
// « Aube » into the entities a Reims brief had to cite — a false fact published
// on the client's site. The department now belongs to the commune.
//
// Where it comes from: the static table of lib/geo/communes.ts first (offline,
// the default territory), then the official commune referential
// geo.api.gouv.fr (no key, no quota announced), remembered for the life of the
// process — a single instance, see CLAUDE.md.
//
// How a name is decided, from what the referential answers:
//
//   one department          → that one, whatever the form says
//   homonyms (Saint-Julien) → the declared department if it is one of them,
//                             otherwise NONE
//   no commune of that name → the declared department: the owner typed a zone
//                             (« Grand Troyes ») and said where it is
//   referential unreachable → NONE
//
// « None » is always preferred to a guess: a page that names no department is
// correct, a page that names the wrong one is not.

import { COMMUNES_AUBE } from '@/lib/geo/communes'
import { campaignDepartment, isNationalCampaign, targetCommunes } from '@/lib/geo/scope'

interface TerritoryCampaign {
  communes?: readonly string[] | null
  department?: string | null
}

/** The departments of the communes bearing exactly this name. Empty: no such commune. */
export type DepartmentCandidates = readonly string[]

/** `null`: the referential could not be asked, which says nothing about the name. */
export type DepartmentLookup = (commune: string) => Promise<DepartmentCandidates | null>

/** Each commune of a campaign (by `communeKey`) and its department, `''` when none can be named. */
export type CommuneDepartments = ReadonlyMap<string, string>

const GEO_API_COMMUNES = 'https://geo.api.gouv.fr/communes'

/** The referential answers in well under a second; a plan must not wait on it longer than this. */
const LOOKUP_TIMEOUT_MS = 5_000

/** Fuzzy matches come back with the exact ones: enough room for every homonym of a common name. */
const LOOKUP_LIMIT = 50

/** « Châlons-en-Champagne », « chalons en champagne » and « CHÂLONS EN CHAMPAGNE » are one commune. */
export function communeKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[\s'’-]+/g, ' ')
    .trim()
}

const STATIC_DEPARTMENTS: ReadonlyMap<string, DepartmentCandidates> = new Map(
  COMMUNES_AUBE.map((commune) => [communeKey(commune.name), [commune.department]] as const)
)

/** The rule of the header, on what the referential said. */
export function chooseDepartment(candidates: DepartmentCandidates | null, declared: string): string {
  if (candidates === null) return ''
  if (candidates.length === 0) return declared
  if (candidates.length === 1) return candidates[0]
  return candidates.find((candidate) => communeKey(candidate) === communeKey(declared)) ?? ''
}

/** Asks geo.api.gouv.fr. Never throws: a failure is `null`, and logged. */
export async function geoApiLookup(commune: string): Promise<DepartmentCandidates | null> {
  const params = new URLSearchParams({ nom: commune, fields: 'nom,departement', limit: String(LOOKUP_LIMIT) })
  try {
    const res = await fetch(`${GEO_API_COMMUNES}?${params}`, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) })
    if (!res.ok) {
      console.warn(`[geo] departement de « ${commune} » : geo.api.gouv.fr HTTP ${res.status}`)
      return null
    }
    return exactCandidates(commune, await res.json())
  } catch (error) {
    console.warn(`[geo] departement de « ${commune} » : ${error instanceof Error ? error.message : String(error)}`)
    return null
  }
}

/** The departments of the entries whose name IS the commune — « Sens », not « Sens-de-Bretagne ». */
export function exactCandidates(commune: string, body: unknown): DepartmentCandidates | null {
  if (!Array.isArray(body)) return null
  const key = communeKey(commune)
  const departments = body.flatMap((entry: unknown) => {
    const { nom, departement } = (entry ?? {}) as { nom?: unknown; departement?: { nom?: unknown } }
    return typeof nom === 'string' && communeKey(nom) === key && typeof departement?.nom === 'string'
      ? [departement.nom]
      : []
  })
  return [...new Set(departments)]
}

// A commune does not change department: an answer is kept for the life of the
// process. A failure is not kept, so the next plan asks again.
const remembered = new Map<string, DepartmentCandidates>()

async function rememberedGeoApiLookup(commune: string): Promise<DepartmentCandidates | null> {
  const key = communeKey(commune)
  const known = remembered.get(key)
  if (known) return known
  const answer = await geoApiLookup(commune)
  if (answer !== null) remembered.set(key, answer)
  return answer
}

async function candidatesFor(commune: string, lookup: DepartmentLookup): Promise<DepartmentCandidates | null> {
  return STATIC_DEPARTMENTS.get(communeKey(commune)) ?? lookup(commune)
}

/** The department of one town of a campaign: `''` on a national campaign or when none can be named. */
export async function resolveCityDepartment(
  campaign: TerritoryCampaign,
  city: string,
  lookup: DepartmentLookup = rememberedGeoApiLookup
): Promise<string> {
  if (isNationalCampaign(campaign) || !city.trim()) return ''
  return chooseDepartment(await candidatesFor(city, lookup), campaignDepartment(campaign))
}

/** Every commune of a campaign and its department, resolved once for a whole plan. */
export async function resolveCommuneDepartments(
  campaign: TerritoryCampaign,
  lookup: DepartmentLookup = rememberedGeoApiLookup
): Promise<CommuneDepartments> {
  const communes = targetCommunes(campaign.communes)
  const departments = await Promise.all(communes.map((commune) => resolveCityDepartment(campaign, commune, lookup)))
  return new Map(communes.map((commune, index) => [communeKey(commune), departments[index]]))
}

/**
 * The department of a town, from a resolution already made.
 *
 * A town outside the campaign's list — the model may name one — was never
 * resolved: it keeps the declared department, as every town did before.
 */
export function departmentOf(campaign: TerritoryCampaign, city: string, departments: CommuneDepartments): string {
  if (isNationalCampaign(campaign) || !city.trim()) return ''
  return departments.get(communeKey(city)) ?? campaignDepartment(campaign)
}

/** The distinct departments a campaign covers, in the order of its communes. */
export function campaignDepartments(campaign: TerritoryCampaign, departments: CommuneDepartments): string[] {
  if (isNationalCampaign(campaign)) return []
  const named = targetCommunes(campaign.communes).map((commune) => departmentOf(campaign, commune, departments))
  return [...new Set(named.filter(Boolean))]
}
