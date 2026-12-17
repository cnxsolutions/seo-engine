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
  source: 'sirene'
}

function rowOf(company: CreatedCompany): CompanyRow {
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
    source: 'sirene',
  }
}

/** Saves the kept companies. `created_at` is left alone on a company already known: it is when it was first seen. */
export async function saveCompanies(companies: readonly CreatedCompany[]): Promise<void> {
  const supabase = createServiceClient()
  for (let start = 0; start < companies.length; start += UPSERT_BATCH) {
    const batch = companies.slice(start, start + UPSERT_BATCH).map(rowOf)
    const { error } = await supabase.from('lead_companies').upsert(batch, { onConflict: 'siren' })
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
