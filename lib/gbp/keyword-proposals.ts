// ─────────────────────────────────────────────────────────────────────────────
// Which searches to follow on Google Maps: every service the business sells (F2, POS-1)
// ─────────────────────────────────────────────────────────────────────────────
//
// One question to the model, over what the tool already read: the validated offer
// sheets, the site's own pages, the searches that show the profile. It proposes,
// the owner ticks. The shape is the code's: no town (the map is already centred
// on it), no name of the business, ten services at most, three searches each.

import { generateJson, type AiModel } from '@/lib/ai/provider'
import { parseAiJsonObject } from '@/lib/ai/openai'
import { listEnginePaths, listPrefillPageRows } from '@/lib/offer/repository'
import { createServiceClient } from '@/lib/supabase'
import { MAX_KEYWORD_LENGTH, townName, townOf } from '@/src/core/domain/gbp/ranking'
import { normalizeKeyword } from '@/src/core/domain/keywords/planner'
import { readTowns, townsOf } from '@/src/core/domain/keywords/towns'
import { fromOfferRow, type OfferProfileRow, type OfferService } from '@/src/core/domain/offer/profile'
import { pickPrefillPages, type PrefillPage, type PrefillPageRow } from '@/src/core/domain/offer/prefill-pages'
import type { MapsProfile, Proposal } from './maps-store'
import { latestMeasure } from './profile-store'

/** The same model that sorts the searches of a campaign: a small one kept bare labels (lib/keywords/campaign-research.ts). */
const PROPOSAL_MODEL: AiModel = 'claude-sonnet'

const MAX_SERVICES = 10
const MAX_PER_SERVICE = 3
const MAX_TITLES = 80
const MAX_SEARCHES = 40
/** Longer, it is a question, and Maps does not answer questions. */
const MAX_WORDS = 5

export interface ProposalSources {
  businessName: string
  town: string | null
  services: readonly OfferService[]
  pages: readonly PrefillPage[]
  /** Every page of the site, by its title: a service with one page only is a service. */
  titles: readonly string[]
  searches: readonly string[]
}

const lines = (items: readonly string[]) => (items.length > 0 ? items.map((item) => `- ${item}`).join('\n') : '- (rien)')

export function buildProposalPrompt({ businessName, town, services, pages, titles, searches }: ProposalSources): { systemPrompt: string; userPrompt: string } {
  return {
    systemPrompt: 'Tu es un consultant en referencement local francais. Tu decris ce que vend une entreprise a partir de ce qu’elle en dit, sans rien inventer. Tu reponds uniquement en JSON valide.',
    userPrompt: `Entreprise : ${businessName}${town ? `, a ${town}` : ''}.

## Ce qu'elle vend, valide par son proprietaire
${lines(services.map(({ name, description }) => [name, description].filter(Boolean).join(' : ')))}

## Ses pages, telles qu'elle les a ecrites
${pages.map(({ path, title, h1, headings, excerpt }) => [`### ${path}`, title, h1, headings.join(' | '), excerpt.slice(0, 600)].filter(Boolean).join('\n')).join('\n\n') || '- (rien)'}

## Les titres de toutes ses pages
${lines(titles)}

## Les recherches qui montrent deja sa fiche Google
${lines(searches)}

## Ce que tu fais
On veut suivre la place de cette entreprise dans Google Maps, service par service.

1. Liste ses services : TOUS ceux que ces textes disent explicitement, ${MAX_SERVICES} au plus, du plus important au moins important
   pour elle. Un service = une chose differente qu'un client vient acheter. Reunis les variantes d'une meme chose.
2. Pour chaque service, 1 a ${MAX_PER_SERVICE} recherches qu'un client tape dans Google Maps pour trouver QUI le fait pres de chez lui.
   La plus courante en premier. Souvent un metier (« plombier », « agence web ») ou un metier et sa prestation
   (« depannage chauffe-eau »).

Regles :
- En francais correct, avec ses accents, en minuscules, ${MAX_WORDS} mots au plus.
- Jamais de ville, de departement ni « pres de chez moi » : la carte est deja centree sur la ville.
- Jamais le nom de l'entreprise, ni celui d'une autre.
- Jamais une question, un prix, un emploi, une formation : la personne cherche un professionnel.
- La meme recherche ne sert qu'une fois.

Reponds avec ce JSON :
{"services":[{"name":"nom court du service","searches":["recherche la plus courante","autre recherche"]}]}`,
  }
}

/** What is kept of the answer: searches one can type, once each, without a town nor the business itself. */
export function readProposals(raw: string, { businessName, town }: Pick<ProposalSources, 'businessName' | 'town'>): Proposal[] {
  const { services } = parseAiJsonObject<{ services?: unknown }>(raw, 'mots-cles de Google Maps')
  const towns = townsOf(town ? [town] : [])
  const own = normalizeKeyword(businessName)
  const seen = new Set<string>()
  const kept: Proposal[] = []
  for (const service of (Array.isArray(services) ? services : []).slice(0, MAX_SERVICES)) {
    const { name, searches } = (typeof service === 'object' && service !== null ? service : {}) as { name?: unknown; searches?: unknown }
    if (typeof name !== 'string' || !name.trim() || !Array.isArray(searches)) continue
    for (const search of searches.slice(0, MAX_PER_SERVICE)) {
      const keyword = typeof search === 'string' ? cleanKeyword(search) : null
      if (!keyword) continue
      const key = normalizeKeyword(keyword)
      if (seen.has(key) || key.split(' ').length > MAX_WORDS || ` ${key} `.includes(` ${own} `) || readTowns(keyword, towns).towns.length > 0) continue
      seen.add(key)
      kept.push({ keyword, service: name.trim().slice(0, 80) })
    }
  }
  return kept
}

/** One search as typed, or null when there is nothing in it. */
export function cleanKeyword(text: string): string | null {
  const keyword = text.replace(/[\p{Cc}"«»]/gu, ' ').replace(/\s+/g, ' ').trim()
  return keyword.length <= MAX_KEYWORD_LENGTH && normalizeKeyword(keyword).length >= 2 ? keyword : null
}

export class NothingToReadError extends Error {}

export async function proposeKeywords(profile: MapsProfile & { site_id: string }): Promise<Proposal[]> {
  const [services, rows, enginePaths, measure] = await Promise.all([
    validatedServices(profile.site_id), listPrefillPageRows(profile.site_id), listEnginePaths(profile.site_id), latestMeasure(profile.id),
  ])
  const pages = pickPrefillPages(rows, { campaignTerms: services.map(({ name }) => name), enginePaths })
  if (services.length === 0 && pages.length === 0) throw new NothingToReadError()

  const area = profile.search_area ?? townOf(profile.address_line)
  const sources: ProposalSources = {
    businessName: profile.business_name, town: area && townName(area), services, pages, titles: ownTitles(rows),
    searches: (measure?.searches ?? []).slice(0, MAX_SEARCHES).map(({ term }) => term),
  }
  return readProposals(await generateJson({ ...buildProposalPrompt(sources), model: PROPOSAL_MODEL, maxTokens: 3_000 }), sources)
}

const ownTitles = (rows: readonly PrefillPageRow[]): string[] =>
  [...new Set(rows.filter(({ origin, generation_id: written }) => origin !== 'engine' && !written).flatMap(({ title, h1 }) => (h1 ?? title)?.trim() || []))].slice(0, MAX_TITLES)

/** The services of every validated offer sheet of the site, once each. */
async function validatedServices(siteId: string): Promise<OfferService[]> {
  const { data, error } = await createServiceClient()
    .from('offer_profiles')
    .select('campaign_id, services, areas, approach, guarantees, proofs, pricing_policy, price_ranges, exclusions, validated_at, updated_at, campaign:campaigns!inner(site_id)')
    .eq('campaign.site_id', siteId)
    .not('validated_at', 'is', null)
    .limit(50)
    .overrideTypes<OfferProfileRow[], { merge: false }>()
  if (error) throw new Error(`fiches offre illisibles : ${error.message}`)
  const byName = new Map((data ?? []).flatMap((row) => fromOfferRow(row).fields.services).map((service) => [normalizeKeyword(service.name), service]))
  return [...byName.values()]
}
