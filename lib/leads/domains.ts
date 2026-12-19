// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the domains: AFNIC's and the companies' candidates (migration 034)
// docs/cadrage-leads.md SRC-4, SRC-5, § 4.4 (P2)
// ─────────────────────────────────────────────────────────────────────────────
//
// Written by batches of 500 on the domain, never one request per domain.
// Each source writes only its own columns: an AFNIC day sets `registered_on`,
// a candidate sets `siren` — a candidate found again keeps the AFNIC day it
// appeared on, and the reverse. A domain that already belongs to a company
// stays its own (`lead_domains_save_candidates`, migration 036): only a proof
// takes it over (P3).

import { createServiceClient } from '@/lib/supabase'
import type { DnsResult } from '@/src/core/domain/leads/domains'
import { UPSERT_BATCH } from './companies'
import { readPaged } from './paged'

export interface CheckedDomain {
  domain: string
  dns: DnsResult
}

/** A company, as much as its domains need: the name and the town they are built from. */
export interface CompanyName {
  siren: string
  name: string
  city: string | null
}

/** A company whose domains are still to be looked for. */
export type UncheckedCompany = CompanyName

async function upsertDomains(rows: ReadonlyArray<Record<string, string>>): Promise<void> {
  const supabase = createServiceClient()
  for (let start = 0; start < rows.length; start += UPSERT_BATCH) {
    const { error } = await supabase.from('lead_domains').upsert(rows.slice(start, start + UPSERT_BATCH), { onConflict: 'domain' })
    if (error) throw new Error(`domaines non enregistrés : ${error.message}`)
  }
}

/** The .fr AFNIC listed on `day`, with what the DNS says of each. */
export async function saveListedDomains(day: string, domains: readonly CheckedDomain[]): Promise<void> {
  const checkedAt = new Date().toISOString()
  await upsertDomains(domains.map(({ domain, dns }) => ({ domain, registered_on: day, dns, dns_checked_at: checkedAt })))
}

/**
 * The domains found for companies, each with the company whose name led to it.
 * A domain already some company's stays its own: a homonym found later does
 * not take it, and the reading of its site, made for the first, stays true.
 */
export async function saveCandidateDomains(domains: ReadonlyArray<CheckedDomain & { siren: string }>): Promise<void> {
  const supabase = createServiceClient()
  for (let start = 0; start < domains.length; start += UPSERT_BATCH) {
    const batch = domains.slice(start, start + UPSERT_BATCH).map(({ domain, siren, dns }) => ({ domain, siren, dns }))
    const { error } = await supabase.rpc('lead_domains_save_candidates', { p_domains: batch })
    if (error) throw new Error(`domaines non enregistrés : ${error.message}`)
  }
}

/**
 * The companies whose domains were never looked for, oldest collected first.
 * Page by page: a day of collection is more than the 1,000 rows the API gives
 * at once. The SIREN breaks the ties of a batch written in one statement.
 */
export async function uncheckedCompanies(limit: number): Promise<UncheckedCompany[]> {
  const supabase = createServiceClient()
  return readPaged<UncheckedCompany>(limit, 'entreprises', (from, to) =>
    supabase
      .from('lead_companies')
      .select('siren,name,city')
      .is('domains_checked_at', null)
      .order('created_at', { ascending: true })
      .order('siren', { ascending: true })
      .range(from, to),
  )
}

export async function markCompaniesChecked(sirens: readonly string[]): Promise<void> {
  const supabase = createServiceClient()
  const checkedAt = new Date().toISOString()
  for (let start = 0; start < sirens.length; start += UPSERT_BATCH) {
    const { error } = await supabase
      .from('lead_companies')
      .update({ domains_checked_at: checkedAt })
      .in('siren', sirens.slice(start, start + UPSERT_BATCH))
    if (error) throw new Error(`entreprises non marquées : ${error.message}`)
  }
}

/** Deletes the AFNIC domains listed before `before` that no company claimed (collecte minimale). */
export async function purgeListedDomains(before: string): Promise<number> {
  const { count, error } = await createServiceClient()
    .from('lead_domains')
    .delete({ count: 'exact' })
    .is('siren', null)
    .lt('registered_on', before)
  if (error) throw new Error(`domaines non purgés : ${error.message}`)
  return count ?? 0
}

export interface DomainFigures {
  /** Companies whose domains have been looked for. */
  checkedCompanies: number
  /** Domains found for them, and among those, the ones with a site. */
  found: number
  withSite: number
}

/** The screen's figures: three counts, no row read. */
export async function domainFigures(): Promise<DomainFigures> {
  const supabase = createServiceClient()
  const [checked, found, withSite] = await Promise.all([
    supabase.from('lead_companies').select('id', { count: 'exact', head: true }).not('domains_checked_at', 'is', null),
    supabase.from('lead_domains').select('id', { count: 'exact', head: true }).not('siren', 'is', null),
    supabase.from('lead_domains').select('id', { count: 'exact', head: true }).not('siren', 'is', null).eq('dns', 'web'),
  ])
  const error = checked.error ?? found.error ?? withSite.error
  if (error) throw new Error(`domaines illisibles : ${error.message}`)
  return { checkedCompanies: checked.count ?? 0, found: found.count ?? 0, withSite: withSite.count ?? 0 }
}
