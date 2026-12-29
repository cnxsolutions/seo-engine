// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the companies kept by the daily collection (migration 033)
// docs/cadrage-leads.md SRC-1, § 4.4 (P1)
// ─────────────────────────────────────────────────────────────────────────────
//
// Written by batches of 500 on the SIREN, never one request per company: a day
// of creations is a few thousand rows. Upserting is what makes a day collected
// twice, or a company read again on a later day, harmless.

import { createServiceClient } from '@/lib/supabase'
import type { CreatedCompany } from '@/src/core/domain/leads/intake'
import type { CompanyName } from './domains'

/** § 4.4: « upsert de 500 lignes sur le SIREN ». */
export const UPSERT_BATCH = 500

interface CompanyRow {
  siren: string
  siret: string
  name: string
  legal_category: string
  activity: string | null
  activity_nomenclature: string | null
  street: string | null
  postal_code: string | null
  city: string | null
  city_code: string | null
  created_on: string
  source: CompanySource
}

/** `sirene`: read as it was being created; `sirene_stock`: already in business (P9e). */
export type CompanySource = 'sirene' | 'sirene_stock'

function rowOf(company: CreatedCompany, source: CompanySource): CompanyRow {
  return {
    siren: company.siren,
    siret: company.siret,
    // A kept company always has a name (intakeVerdict); the fallback keeps the type honest.
    name: company.name?.trim() ?? '',
    legal_category: company.legalCategory,
    activity: company.activity,
    activity_nomenclature: company.activityNomenclature,
    street: company.address.street,
    postal_code: company.address.postalCode,
    city: company.address.city,
    city_code: company.address.cityCode,
    created_on: company.createdOn,
    source,
  }
}

/** Saves the kept companies. `created_at` is left alone on a company already known: it is when it was first seen. */
export const saveCompanies = (companies: readonly CreatedCompany[]): Promise<void> => upsertCompanies(companies, 'sirene', false)

/** Saves firms already in business (P9e). One already known keeps everything it has: its source, its window, its history. */
export const saveEstablished = (companies: readonly CreatedCompany[]): Promise<void> => upsertCompanies(companies, 'sirene_stock', true)

async function upsertCompanies(companies: readonly CreatedCompany[], source: CompanySource, ignoreDuplicates: boolean): Promise<void> {
  const supabase = createServiceClient()
  for (let start = 0; start < companies.length; start += UPSERT_BATCH) {
    const batch = companies.slice(start, start + UPSERT_BATCH).map((company) => rowOf(company, source))
    const { error } = await supabase.from('lead_companies').upsert(batch, { onConflict: 'siren', ignoreDuplicates })
    if (error) throw new Error(`entreprises non enregistrées : ${error.message}`)
  }
}

/** How many companies the collection has kept so far, for the screen. */
export async function countCompanies(): Promise<number> {
  const { count, error } = await createServiceClient()
    .from('lead_companies')
    .select('id', { count: 'exact', head: true })
  if (error) throw new Error(`entreprises illisibles : ${error.message}`)
  return count ?? 0
}

/**
 * The companies to review on `today` (QUAL-5), by SIREN after `after`: still
 * without a site, 30 then 60 days after their creation. The rule is the SQL
 * function's (`lead_reviews_due`, migration 036), which sends 1,000 at most.
 */
export async function companiesDueForReview(today: string, after: string | null, limit: number): Promise<CompanyName[]> {
  const { data, error } = await createServiceClient().rpc('lead_reviews_due', { p_today: today, p_after: after, p_limit: limit })
  if (error) throw new Error(`entreprises à revoir illisibles : ${error.message}`)
  return (data ?? []) as CompanyName[]
}

/**
 * Dates the review of these companies, gives back to the night's reading
 * their domains that showed no site, and sends them back to qualification.
 * Returns how many domains are to be read again.
 */
export async function markCompaniesReviewed(sirens: readonly string[], today: string): Promise<number> {
  if (sirens.length === 0) return 0
  const { data, error } = await createServiceClient().rpc('lead_review_companies', { p_sirens: sirens, p_today: today })
  if (error) throw new Error(`revue non enregistrée : ${error.message}`)
  return typeof data === 'number' ? data : 0
}
