// ─────────────────────────────────────────────────────────────────────────────
// offer_profiles (migration 040), et ce que le pré-remplissage lit du site
// ─────────────────────────────────────────────────────────────────────────────
//
// Colonnes nommées, listes bornées, clé de service — côté serveur seulement.
// L'identifiant de campagne vient d'une route de l'opérateur (derrière
// proxy.ts) ou du planificateur, jamais d'un espace client.

import { createServiceClient } from '@/lib/supabase'
import {
  fromOfferRow,
  toOfferColumns,
  type OfferProfileDto,
  type OfferProfileFields,
  type OfferProfileRow,
} from '@/src/core/domain/offer/profile'
import type { PrefillPageRow } from '@/src/core/domain/offer/prefill-pages'

const OFFER_COLUMNS =
  'campaign_id,services,areas,approach,guarantees,proofs,pricing_policy,price_ranges,exclusions,validated_at,updated_at'

/** Plus qu'il n'en faut pour choisir une douzaine de pages : le crawl s'arrête à 300. */
const MAX_SITE_PAGES = 400
const MAX_ENGINE_SLUGS = 1000

function fail(action: string, message: string): never {
  throw new Error(`[fiche offre] ${action} : ${message}`)
}

export async function getOfferProfile(campaignId: string): Promise<OfferProfileDto | null> {
  const { data, error } = await createServiceClient()
    .from('offer_profiles')
    .select(OFFER_COLUMNS)
    .eq('campaign_id', campaignId)
    .maybeSingle()
  if (error) fail('lecture', error.message)
  return data ? fromOfferRow(data as unknown as OfferProfileRow) : null
}

/** La fiche validée, ou null. Lève quand elle est illisible : « pas validée » doit rester un fait. */
export async function readValidatedOffer(campaignId: string): Promise<OfferProfileFields | null> {
  const profile = await getOfferProfile(campaignId)
  return profile?.validatedAt ? profile.fields : null
}

/** Un site a une fiche par campagne ; au-delà, il n'en reste que d'anciennes. */
const MAX_SITE_OFFERS = 50

/** Toutes les fiches validées d'un site, une par campagne : ce que l'entreprise vend, quelle que soit la campagne. */
export async function listValidatedOffers(siteId: string): Promise<OfferProfileFields[]> {
  const { data, error } = await createServiceClient()
    .from('offer_profiles')
    .select(`${OFFER_COLUMNS}, campaign:campaigns!inner(site_id)`)
    .eq('campaign.site_id', siteId)
    .not('validated_at', 'is', null)
    .order('validated_at', { ascending: false })
    .limit(MAX_SITE_OFFERS)
  if (error) fail('fiches du site', error.message)
  return (data ?? []).map((row) => fromOfferRow(row as unknown as OfferProfileRow).fields)
}

/**
 * La fiche que la génération a le droit de lire : validée, sinon rien.
 *
 * Ne lève pas : une page s'écrit sans la fiche plutôt que de ne pas s'écrire,
 * exactement comme avant M1. L'échec est dit dans la console, pas avalé.
 */
export async function getValidatedOffer(campaignId: string | null | undefined): Promise<OfferProfileFields | null> {
  if (!campaignId) return null
  try {
    return await readValidatedOffer(campaignId)
  } catch (error) {
    console.warn(`[fiche offre] illisible pour la campagne ${campaignId}, generation sans elle : ${error instanceof Error ? error.message : error}`)
    return null
  }
}

/**
 * Écrit la fiche entière. `validated` faux la remet en brouillon : une fiche
 * modifiée sans être revalidée cesse d'être lue par la génération.
 */
export async function saveOfferProfile(
  campaignId: string,
  fields: OfferProfileFields,
  validated: boolean,
): Promise<OfferProfileDto> {
  const { data, error } = await createServiceClient()
    .from('offer_profiles')
    .upsert(
      { campaign_id: campaignId, ...toOfferColumns(fields), validated_at: validated ? new Date().toISOString() : null },
      { onConflict: 'campaign_id' },
    )
    .select(OFFER_COLUMNS)
    .single()
  if (error || !data) fail('enregistrement', error?.message ?? 'aucune ligne rendue')
  return fromOfferRow(data as unknown as OfferProfileRow)
}

/** Les pages lues sur le site, pour le pré-remplissage. */
export async function listPrefillPageRows(siteId: string): Promise<PrefillPageRow[]> {
  const { data, error } = await createServiceClient()
    .from('site_pages')
    .select('path,url,title,meta_description,h1,h2s,content_excerpt,origin,generation_id,robots_noindex')
    .eq('site_id', siteId)
    .order('path', { ascending: true })
    .limit(MAX_SITE_PAGES)
  if (error) fail('pages du site', error.message)
  return (data ?? []) as unknown as PrefillPageRow[]
}

/** Les adresses que le moteur a produites sur ce site, quel que soit leur sort. */
export async function listEnginePaths(siteId: string): Promise<Set<string>> {
  const { data, error } = await createServiceClient()
    .from('generations')
    .select('slug')
    .eq('site_id', siteId)
    .not('slug', 'is', null)
    .order('created_at', { ascending: false })
    .limit(MAX_ENGINE_SLUGS)
  if (error) fail('pages du moteur', error.message)
  return new Set(
    ((data ?? []) as Array<{ slug: string | null }>)
      .map((row) => (row.slug ?? '').replace(/^\/+|\/+$/g, ''))
      .filter(Boolean)
      .map((slug) => `/${slug}`),
  )
}
