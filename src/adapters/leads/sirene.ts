// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the INSEE Sirene API (version 3.11)
// docs/cadrage-leads.md SRC-1, § 4.2 (P1)
// ─────────────────────────────────────────────────────────────────────────────
//
// Reads the head offices of the companies INSEE processed on a given day and
// created within the contact window (src/core/domain/leads/collection-days.ts),
// or those of an activity already in business in a department (P9e), and turns
// each into a CreatedCompany. It decides nothing: the entry rules
// (intake.ts) do.
//
// Version 3.11, not the V4 in beta since October 2026 (api-sirene/4, official
// mid-2027): INSEE keeps 3.11 until mid-2028, and V4 has no `GET /siret` search
// at all. A key is subscribed to ONE of them: a key from a V4-only
// subscription is refused here (401), as on 17/12/2026.
//
// Three constraints of the source shape this file:
//   - a quota of 30 requests per minute for the whole key: requests are spaced,
//     and a refusal for quota waits a minute before trying again;
//   - pages of 1,000 at most, followed by cursor;
//   - an empty search answers 404 with « Aucun élément trouvé », which is a day
//     without creations, not a failure.
//
// A failure is LOUD (SireneUnavailableError): a collection that silently read
// nothing would record a day without creations.
//
// Collecte minimale: the names of natural persons (nomUniteLegale, prénoms) are
// never read — individual entrepreneurs are excluded anyway (R3).

import type { CreatedCompany } from '@/src/core/domain/leads/intake'
import { creationWindow } from '@/src/core/domain/leads/collection-days'

export const SIRENE_BASE_URL = 'https://api.insee.fr/api-sirene/3.11'
/** The header of the « simple » security of portail-api.insee.fr. */
export const SIRENE_KEY_HEADER = 'X-INSEE-Api-Key-Integration'

const PAGE_SIZE = 1000
/** 30 requests per minute: one every 2.1 s stays under it, with room for a « Vérifier la clé ». */
const MIN_INTERVAL_MS = 2_100
const QUOTA_WAIT_MS = 61_000
const QUOTA_RETRIES = 2
const NETWORK_RETRIES = 1
const RETRY_DELAY_MS = 5_000
const TIMEOUT_MS = 60_000
/** 50,000 head offices in a day is far beyond any day of creations: past it, the cursor is looping. */
const MAX_PAGES = 50

/** What Sirene writes in place of a field it may not show (partial diffusion). */
const NOT_DISCLOSED = '[ND]'

export class SireneUnavailableError extends Error {
  constructor(message: string, readonly kind: 'auth' | 'quota' | 'network' | 'status' | 'format') {
    super(message)
    this.name = 'SireneUnavailableError'
  }
}

export interface SireneDeps {
  fetch: typeof fetch
  sleep: (ms: number) => Promise<void>
}

const defaultDeps: SireneDeps = {
  fetch,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

/**
 * The search for `day`: head offices whose legal unit INSEE processed that day
 * and that were created within the contact window. Every other filter is the
 * entry rules' business, so that the day's figures count every exclusion.
 */
export function creationsQuery(day: string): string {
  const { from, to } = creationWindow(day)
  return [
    'etablissementSiege:true',
    `dateDernierTraitementUniteLegale:[${day}T00:00:00 TO ${day}T23:59:59]`,
    `dateCreationUniteLegale:[${from} TO ${to}]`,
  ].join(' AND ')
}

/**
 * The active head offices of an activity in a department, created before a day
 * (P9e). The activity is a prefix: the letter of a code changes with the
 * nomenclature of January 2027.
 */
export function establishedQuery(activity: string, department: string, createdBefore: string): string {
  return [
    'etablissementSiege:true',
    'etatAdministratifUniteLegale:A',
    `activitePrincipaleUniteLegale:${activity}*`,
    `codeCommuneEtablissement:${department}*`,
    `dateCreationUniteLegale:[* TO ${createdBefore}]`,
  ].join(' AND ')
}

export function searchUrl(query: string, cursor: string): string {
  const params = new URLSearchParams({ q: query, nombre: String(PAGE_SIZE), curseur: cursor })
  return `${SIRENE_BASE_URL}/siret?${params.toString()}`
}

/** Every head office of the day's creations, deduplicated on the SIREN. */
export const readCreations = (day: string, apiKey: string, deps: SireneDeps = defaultDeps): Promise<CreatedCompany[]> =>
  readAll(creationsQuery(day), apiKey, deps)

export const readEstablished = (
  { activity, department, createdBefore }: { activity: string; department: string; createdBefore: string },
  apiKey: string,
  deps: SireneDeps = defaultDeps,
): Promise<CreatedCompany[]> => readAll(establishedQuery(activity, department, createdBefore), apiKey, deps)

async function readAll(query: string, apiKey: string, deps: SireneDeps): Promise<CreatedCompany[]> {
  const companies = new Map<string, CreatedCompany>()
  const pacer = createPacer(deps)
  let cursor = '*'

  for (let page = 0; page < MAX_PAGES; page++) {
    const body = await getPage(searchUrl(query, cursor), apiKey, deps, pacer)
    if (body === null) return [...companies.values()]

    for (const raw of body.etablissements) {
      const company = companyOf(raw)
      companies.set(company.siren, company)
    }
    const next = body.header.curseurSuivant
    if (!next || next === cursor || body.etablissements.length === 0) return [...companies.values()]
    cursor = next
  }
  throw new SireneUnavailableError(`plus de ${MAX_PAGES} pages : curseur suspect`, 'format')
}

/** One cheap call that only a valid, subscribed key gets through: the « Vérifier la clé » of Paramètres. */
export async function checkSireneKey(apiKey: string, deps: Pick<SireneDeps, 'fetch'> = defaultDeps): Promise<{ ok: boolean; message: string }> {
  const response = await deps.fetch(`${SIRENE_BASE_URL}/informations`, {
    headers: { [SIRENE_KEY_HEADER]: apiKey, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (response.ok) return { ok: true, message: 'Clé acceptée par l’Insee.' }
  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      message: 'Clé refusée par l’Insee : elle doit venir d’une application abonnée à l’API Sirene 3.11 (une souscription à la V4 seule ne suffit pas).',
    }
  }
  if (response.status === 429) return { ok: false, message: 'Quota de l’Insee atteint (30 requêtes par minute) : réessayez dans une minute.' }
  return { ok: false, message: `L’Insee a répondu ${response.status}.` }
}

// ─── Transport ──────────────────────────────────────────────────────────────

interface SearchHeader {
  statut?: number
  message?: string
  total?: number
  curseur?: string
  curseurSuivant?: string
}

interface SearchBody {
  header: SearchHeader
  etablissements: RawEtablissement[]
}

type Pacer = () => Promise<void>

/**
 * When the last search left, process-wide: the quota is the key's, not the
 * day's, and a week caught up in one run reads several days in a row. The
 * scheduler runs one collection at a time, in one process (CLAUDE.md).
 */
let lastSearchAt = 0

function createPacer(deps: SireneDeps): Pacer {
  return async () => {
    const wait = lastSearchAt + MIN_INTERVAL_MS - Date.now()
    if (lastSearchAt > 0 && wait > 0) await deps.sleep(wait)
    lastSearchAt = Date.now()
  }
}

/** One page of a search; null when the search has no result at all. */
async function getPage(url: string, apiKey: string, deps: SireneDeps, pace: Pacer): Promise<SearchBody | null> {
  let quotaRetries = QUOTA_RETRIES
  let networkRetries = NETWORK_RETRIES

  for (;;) {
    await pace()
    let response: Response
    try {
      response = await deps.fetch(url, {
        headers: { [SIRENE_KEY_HEADER]: apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (error) {
      if (networkRetries-- > 0) {
        await deps.sleep(RETRY_DELAY_MS)
        continue
      }
      throw new SireneUnavailableError(`Sirene injoignable : ${error instanceof Error ? error.message : String(error)}`, 'network')
    }

    if (response.status === 429) {
      if (quotaRetries-- > 0) {
        await deps.sleep(QUOTA_WAIT_MS)
        continue
      }
      throw new SireneUnavailableError('quota de 30 requêtes par minute dépassé, même après attente', 'quota')
    }
    if (response.status === 401 || response.status === 403) {
      throw new SireneUnavailableError(`clé refusée par l’Insee (${response.status})`, 'auth')
    }

    const body = (await response.json().catch(() => null)) as Partial<SearchBody> | null
    if (response.status === 404 && /aucun élément/i.test(body?.header?.message ?? '')) return null
    if (response.status >= 500 && networkRetries-- > 0) {
      await deps.sleep(RETRY_DELAY_MS)
      continue
    }
    if (!response.ok) {
      throw new SireneUnavailableError(`Sirene a répondu ${response.status}${body?.header?.message ? ` : ${body.header.message}` : ''}`, 'status')
    }
    if (!body?.header || !Array.isArray(body.etablissements)) {
      throw new SireneUnavailableError('réponse de Sirene illisible (ni en-tête ni établissements)', 'format')
    }
    return { header: body.header, etablissements: body.etablissements }
  }
}

// ─── Mapping ────────────────────────────────────────────────────────────────

interface RawUniteLegale {
  statutDiffusionUniteLegale?: string | null
  etatAdministratifUniteLegale?: string | null
  dateCreationUniteLegale?: string | null
  categorieJuridiqueUniteLegale?: string | null
  denominationUniteLegale?: string | null
  denominationUsuelle1UniteLegale?: string | null
  sigleUniteLegale?: string | null
  activitePrincipaleUniteLegale?: string | null
  nomenclatureActivitePrincipaleUniteLegale?: string | null
}

interface RawAdresse {
  numeroVoieEtablissement?: string | null
  indiceRepetitionEtablissement?: string | null
  typeVoieEtablissement?: string | null
  libelleVoieEtablissement?: string | null
  codePostalEtablissement?: string | null
  libelleCommuneEtablissement?: string | null
  codeCommuneEtablissement?: string | null
}

interface RawPeriodeEtablissement {
  enseigne1Etablissement?: string | null
  denominationUsuelleEtablissement?: string | null
}

export interface RawEtablissement {
  siren?: string | null
  siret?: string | null
  uniteLegale?: RawUniteLegale | null
  adresseEtablissement?: RawAdresse | null
  periodesEtablissement?: RawPeriodeEtablissement[] | null
}

/** A value as Sirene gives it, or null when absent, blank or withheld (`[ND]`). */
function text(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed && trimmed !== NOT_DISCLOSED ? trimmed : null
}

export function companyOf(raw: RawEtablissement): CreatedCompany {
  const unit = raw.uniteLegale ?? {}
  const address = raw.adresseEtablissement ?? {}
  // The current period comes first in a 3.11 answer.
  const period = raw.periodesEtablissement?.[0] ?? {}

  const street = [
    text(address.numeroVoieEtablissement),
    text(address.indiceRepetitionEtablissement),
    text(address.typeVoieEtablissement),
    text(address.libelleVoieEtablissement),
  ].filter(Boolean).join(' ')

  return {
    siren: text(raw.siren) ?? '',
    siret: text(raw.siret) ?? '',
    name:
      text(unit.denominationUniteLegale) ??
      text(unit.denominationUsuelle1UniteLegale) ??
      text(period.denominationUsuelleEtablissement) ??
      text(period.enseigne1Etablissement) ??
      text(unit.sigleUniteLegale),
    legalCategory: text(unit.categorieJuridiqueUniteLegale) ?? '',
    activity: text(unit.activitePrincipaleUniteLegale),
    activityNomenclature: text(unit.nomenclatureActivitePrincipaleUniteLegale),
    diffusion: text(unit.statutDiffusionUniteLegale) ?? '',
    administrativeState: text(unit.etatAdministratifUniteLegale) ?? '',
    createdOn: text(unit.dateCreationUniteLegale) ?? '',
    address: {
      street: street || null,
      postalCode: text(address.codePostalEtablissement),
      city: text(address.libelleCommuneEtablissement),
      cityCode: text(address.codeCommuneEtablissement),
    },
  }
}
