// ─────────────────────────────────────────────────────────────────────────────
// Pré-remplir la fiche offre depuis le site (M1, OFF-2)
// ─────────────────────────────────────────────────────────────────────────────
//
// Un appel au modèle, sur les pages que le crawler a déjà lues : aucun crawl
// n'est lancé ici. Le résultat est une PROPOSITION rendue à l'écran, jamais
// écrite en base : l'opérateur la relit, la corrige, puis l'enregistre ou la
// valide (décision 11). Une fiche validée n'est donc jamais écrasée par l'IA.
//
// Le modèle recopie ce que le site dit, il ne déduit pas : une preuve ou une
// garantie qu'il aurait imaginée deviendrait, une fois validée par mégarde, un
// fait que le rédacteur a le droit de publier.

import { DEFAULT_PLANNING_MODEL, generateJson } from '@/lib/ai/provider'
import { parseAiJsonObject } from '@/lib/ai/openai'
import { getGoogleContext } from '@/lib/google/context'
import { isNationalCampaign, targetCommunes } from '@/lib/geo/scope'
import type { Campaign } from '@/lib/types'
import { normalizeOfferFields, type OfferProfileFields } from '@/src/core/domain/offer/profile'
import { pickPrefillPages, type PrefillPage } from '@/src/core/domain/offer/prefill-pages'
import { listEnginePaths, listPrefillPageRows } from './repository'

export type PrefillCampaign = Pick<Campaign, 'business_name' | 'business_type' | 'keywords' | 'communes'> & {
  site?: { url?: string | null } | null
}

export interface PrefillInput {
  campaign: PrefillCampaign
  pages: readonly PrefillPage[]
  /** Les catégories du Google Business Profile, quand le site en a un. */
  gbpServices: readonly string[]
}

export interface OfferProposal {
  fields: OfferProfileFields
  /** Les adresses des pages lues : l'écran dit d'où vient la proposition. */
  pagesRead: string[]
}

export class PrefillUnavailableError extends Error {}

export function buildPrefillPrompt(input: PrefillInput): string {
  const { campaign } = input
  const national = isNationalCampaign(campaign)
  const pages = input.pages.map((page) => [
    `### ${page.path}`,
    page.title ? `Titre : ${page.title}` : '',
    page.h1 ? `H1 : ${page.h1}` : '',
    page.metaDescription ? `Description : ${page.metaDescription}` : '',
    page.headings.length ? `Intertitres : ${page.headings.join(' | ')}` : '',
    page.excerpt ? `Texte : ${page.excerpt}` : '',
  ].filter(Boolean).join('\n'))

  return `
Campagne a decrire :
- Entreprise : ${campaign.business_name}
- Activite de la campagne : ${campaign.business_type}
- Mots-cles de la campagne : ${campaign.keywords.join(', ') || 'aucun'}
- Zone de la campagne : ${national ? 'toute la France' : targetCommunes(campaign.communes).join(', ')}
- Site : ${campaign.site?.url ?? ''}
${input.gbpServices.length ? `- Categories Google Business Profile : ${input.gbpServices.join(', ')}` : ''}

Pages du site, telles que l'entreprise les a ecrites :
${pages.join('\n\n')}

Objectif : remplir la fiche offre de CETTE campagne, a partir de ce que ces pages disent EXPLICITEMENT.

Regles :
1. Tu recopies, tu ne deduis pas. Un service, une garantie, une preuve, un prix ou une zone qui n'est pas ecrit
   dans les pages ci-dessus n'entre pas dans la fiche. Une rubrique sans information reste vide : le
   proprietaire la completera.
2. Seulement ce qui releve de l'activite de la campagne. Un site peut vendre plusieurs choses : un service du
   site qui ne correspond ni a l'activite ni aux mots-cles de la campagne n'entre pas.
3. services : 1 a 12 services, chacun avec un nom court (ce que le client achete), une description d'une
   phrase et, si le site le dit, a qui il s'adresse.
4. proofs : annees d'existence, certifications, labels, assurances, realisations nommees, chiffres —
   recopies mot pour mot tels que le site les ecrit. Jamais un avis client ni une note.
5. guarantees : ce que l'entreprise promet (devis gratuit, delai d'intervention, garantie decennale…),
   seulement si c'est ecrit.
6. approach : la facon de travailler, en 2 a 4 phrases, dans les mots du site (etapes, methode, suivi).
7. pricing_policy : "ranges" seulement si le site affiche des prix ; price_ranges les recopie alors tels
   quels (« Site vitrine : a partir de 990 € HT »). Sinon "never" et une liste vide.
8. areas : les communes, departements ou regions que le site dit desservir. Sinon la zone de la campagne.
9. exclusions : ce que le site dit NE PAS faire. Sinon une liste vide.

Reponds avec ce JSON :
{
  "services": [{ "name": "string", "description": "string", "audience": "string" }],
  "areas": ["string"],
  "approach": "string",
  "guarantees": ["string"],
  "proofs": ["string"],
  "pricing_policy": "never|ranges",
  "price_ranges": ["string"],
  "exclusions": ["string"]
}
`.trim()
}

/**
 * La réponse du modèle, ramenée à une fiche bornée. Une zone vide retombe sur
 * celle de la campagne : c'est l'information sûre que le moteur a déjà.
 */
export function readPrefillAnswer(raw: string, campaign: PrefillCampaign): OfferProfileFields {
  const parsed = parseAiJsonObject<Record<string, unknown>>(raw, 'pre-remplissage de la fiche offre')
  const fields = normalizeOfferFields({
    services: parsed.services,
    areas: parsed.areas,
    approach: parsed.approach,
    guarantees: parsed.guarantees,
    proofs: parsed.proofs,
    pricingPolicy: parsed.pricing_policy,
    priceRanges: parsed.price_ranges,
    exclusions: parsed.exclusions,
  })
  if (fields.areas.length > 0) return fields
  const areas = isNationalCampaign(campaign) ? ['France entière'] : targetCommunes(campaign.communes)
  return normalizeOfferFields({ ...fields, areas })
}

export async function prefillOffer(campaign: PrefillCampaign & { site_id?: string | null }): Promise<OfferProposal> {
  if (!campaign.site_id) throw new PrefillUnavailableError('Cette campagne n’est reliée à aucun site.')

  const [rows, enginePaths, google] = await Promise.all([
    listPrefillPageRows(campaign.site_id),
    listEnginePaths(campaign.site_id),
    getGoogleContext(campaign.site_id).catch((error: unknown) => {
      console.warn(`[fiche offre] contexte Google illisible, pre-remplissage sans lui : ${error instanceof Error ? error.message : error}`)
      return null
    }),
  ])

  const pages = pickPrefillPages(rows, {
    campaignTerms: [campaign.business_type, ...campaign.keywords],
    enginePaths,
  })
  if (pages.length === 0) {
    throw new PrefillUnavailableError(
      'Aucune page du site n’a encore été lue : lancez l’analyse du site, puis pré-remplissez la fiche.',
    )
  }

  const raw = await generateJson({
    systemPrompt:
      "Tu es un consultant qui decrit l'offre d'une entreprise a partir de son site, sans rien inventer. Tu reponds uniquement en JSON valide.",
    userPrompt: buildPrefillPrompt({ campaign, pages, gbpServices: google?.gbp?.services ?? [] }),
    model: DEFAULT_PLANNING_MODEL,
    maxTokens: 2500,
    temperature: 0.2,
    standIn: true,
  })

  return { fields: readPrefillAnswer(raw, campaign), pagesRead: pages.map((page) => page.path) }
}
