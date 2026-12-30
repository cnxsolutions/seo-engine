// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what the reading of each site found (migrations 035, 046)
// docs/cadrage-leads.md QUAL-1 to QUAL-3 (P3)
// ─────────────────────────────────────────────────────────────────────────────
//
// The night's reading writes its results by batches, through one SQL function
// (`lead_domains_save_readings`): an upsert could not leave the other columns
// of a domain alone. The qualification then reads them back per company.
//
// R14: an error carries the database's message, never an address.

import { createServiceClient } from '@/lib/supabase'
import type { SoughtCompany } from '@/src/adapters/leads/site-reader'
import type { DnsResult } from '@/src/core/domain/leads/domains'
import type { DomainReading } from '@/src/core/domain/leads/qualification'
import type { SiteClass } from '@/src/core/domain/leads/site'
import { UPSERT_BATCH } from './companies'
import { readPaged } from './paged'

interface CompanyRow {
  name: string
  street: string | null
  postal_code: string | null
  city: string | null
}

/** A domain whose site is still to be read, with the company its name was tried for. */
export interface UnreadDomain {
  domain: string
  company: SoughtCompany | null
}

/** What the reading of one site found, as it is stored. */
export interface StoredSiteReading {
  domain: string
  siteClass: SiteClass | null
  siteUrl: string | null
  sirensFound: readonly string[]
  email: string | null
  emailPage: string | null
  nameSeen: boolean | null
  addressSeen: boolean | null
}

/** A domain as the qualification sees it: its reading, and the company it belongs to. */
export type OwnedReading = DomainReading & { siren: string | null }

/** Past any real need: a whole day of domains is ~5,000. */
const NO_LIMIT = 1_000_000

/**
 * The domains with a web address not read yet, up to `limit`: the companies'
 * candidates first, oldest first — they make prospects —, then AFNIC's, the
 * most recent day first.
 */
export async function unreadDomains(limit: number): Promise<UnreadDomain[]> {
  const supabase = createServiceClient()
  const candidates = await readPaged<{ domain: string; lead_companies: CompanyRow | CompanyRow[] | null }>(limit, 'domaines', (from, to) =>
    supabase
      .from('lead_domains')
      .select('domain,lead_companies!lead_domains_siren_fkey(name,street,postal_code,city)')
      .eq('dns', 'web')
      .is('read_at', null)
      .not('siren', 'is', null)
      .order('created_at', { ascending: true })
      .order('domain', { ascending: true })
      .range(from, to),
  )
  const listed =
    candidates.length < limit
      ? await readPaged<{ domain: string }>(limit - candidates.length, 'domaines', (from, to) =>
          supabase
            .from('lead_domains')
            .select('domain')
            .eq('dns', 'web')
            .is('read_at', null)
            .is('siren', null)
            .order('registered_on', { ascending: false })
            .order('domain', { ascending: true })
            .range(from, to),
        )
      : []
  return [
    ...candidates.map((row) => ({ domain: row.domain, company: soughtCompany(row.lead_companies) })),
    ...listed.map((row) => ({ domain: row.domain, company: null })),
  ]
}

/** One company per domain: PostgREST sends it as an object, the untyped client calls it a list. */
function soughtCompany(sent: CompanyRow | CompanyRow[] | null): SoughtCompany | null {
  const row = Array.isArray(sent) ? sent[0] : sent
  return row ? { name: row.name, street: row.street, postalCode: row.postal_code, city: row.city } : null
}

/** One write for the whole batch: the base keeps all of it, or refuses all of it for one bad value. */
type WriteReadings = (batch: readonly StoredSiteReading[]) => Promise<'saved' | 'refused'>

/** SQLSTATE classes 22 and 23: a value is at fault, not the base. */
const isValueRefused = (code: string): boolean => /^2[23]/.test(code)

const writeReadings: WriteReadings = async (batch) => {
  const { error } = await createServiceClient().rpc('lead_domains_save_readings', {
    p_readings: batch.map((reading) => ({
      domain: reading.domain,
      site_class: reading.siteClass,
      site_url: reading.siteUrl,
      sirens_found: reading.sirensFound,
      email: reading.email,
      email_page: reading.emailPage,
      name_seen: reading.nameSeen,
      address_seen: reading.addressSeen,
    })),
  })
  if (!error) return 'saved'
  if (isValueRefused(error.code)) return 'refused'
  throw new Error(`lectures non enregistrées : ${error.message}`)
}

/**
 * Records the readings, and sends back to qualification any company a site just
 * declared. Answers the domains whose reading the base refused: recorded as read
 * with nothing in it. Left unread, one such site stopped every night at the same
 * place, and none of those behind it was ever read (30/12/2026).
 */
export async function saveReadings(readings: readonly StoredSiteReading[], write: WriteReadings = writeReadings): Promise<string[]> {
  const refused: string[] = []
  for (let start = 0; start < readings.length; start += UPSERT_BATCH) {
    refused.push(...(await saveBatch(readings.slice(start, start + UPSERT_BATCH), write)))
  }
  return refused
}

/** A refused batch is cut in two until the reading at fault stands alone. */
async function saveBatch(batch: readonly StoredSiteReading[], write: WriteReadings): Promise<string[]> {
  if ((await write(batch)) === 'saved') return []
  if (batch.length > 1) {
    const half = Math.ceil(batch.length / 2)
    return [...(await saveBatch(batch.slice(0, half), write)), ...(await saveBatch(batch.slice(half), write))]
  }
  const [{ domain }] = batch
  const nothing = { domain, siteClass: null, siteUrl: null, sirensFound: [], email: null, emailPage: null, nameSeen: null, addressSeen: null }
  if ((await write([nothing])) === 'refused') throw new Error('lectures non enregistrées : la base refuse même une lecture vide')
  return [domain]
}

interface ReadingRow {
  domain: string
  siren: string | null
  dns: DnsResult
  registered_on: string | null
  read_at: string | null
  site_class: SiteClass | null
  site_url: string | null
  sirens_found: string[] | null
  email: string | null
  email_page: string | null
  name_seen: boolean | null
  address_seen: boolean | null
}

const READING_COLUMNS = 'domain,siren,dns,registered_on,read_at,site_class,site_url,sirens_found,email,email_page,name_seen,address_seen'

/** Every domain that may be one of these companies': the ones tried for them, and the sites that declare their SIREN. */
export async function readingsFor(sirens: readonly string[]): Promise<OwnedReading[]> {
  if (sirens.length === 0) return []
  const supabase = createServiceClient()
  const [owned, declaring] = await Promise.all([
    readPaged<ReadingRow>(NO_LIMIT, 'domaines', (from, to) =>
      supabase.from('lead_domains').select(READING_COLUMNS).in('siren', sirens).order('domain', { ascending: true }).range(from, to),
    ),
    readPaged<ReadingRow>(NO_LIMIT, 'domaines', (from, to) =>
      supabase
        .from('lead_domains')
        .select(READING_COLUMNS)
        .overlaps('sirens_found', sirens)
        .order('domain', { ascending: true })
        .range(from, to),
    ),
  ])
  const byDomain = new Map<string, OwnedReading>()
  for (const row of [...owned, ...declaring]) {
    byDomain.set(row.domain, {
      domain: row.domain,
      siren: row.siren,
      dns: row.dns,
      registeredOn: row.registered_on,
      readAt: row.read_at,
      siteClass: row.site_class,
      siteUrl: row.site_url,
      sirensFound: row.sirens_found ?? [],
      email: row.email,
      emailPage: row.email_page,
      nameSeen: row.name_seen,
      addressSeen: row.address_seen,
    })
  }
  return [...byDomain.values()]
}
