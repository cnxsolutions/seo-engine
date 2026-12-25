// ─────────────────────────────────────────────────────────────────────────────
// A campaign's keyword research, from its seeds to its subjects (M4)
// SEO Engine - Orchestration. docs/cadrage-mots-cles.md § 2, steps 2 to 4.
// ─────────────────────────────────────────────────────────────────────────────
//
// Two moments, days apart when the queue is long, and a third one a month later:
//
//   startCampaignResearch   the operator asks. The seeds are chosen, the ones a
//                           recent search already answers are read back from it,
//                           the others wait in `keyword_research_runs` for the
//                           passes of R9 (research-queue.ts).
//   buildReadyResearches    every few minutes. A research whose searches have
//                           all answered is turned into subjects: rules, one
//                           model call, coverage, score, one transaction.
//   refreshOldestResearch   every day. A research of more than a month is asked
//                           again, so that the calendar reads fresh volumes.
//
// Nothing is written on the site and nothing is planned here: a subject waits
// for the operator (decision 4). The offer sheet must be validated: it is what
// says which keyword is the business's (OFF-4), and without it the model would
// guess.
//
// A build that fails is said and stops there. Asked again, it costs no new
// search: its seeds are read from the same ones, still fresh.

import { parseAiJsonObject } from '@/lib/ai/openai'
import { generateJson, type AiModel } from '@/lib/ai/provider'
import { getCampaignByIdSafe, type SafeCampaign } from '@/lib/db'
import { loadSiteInventory } from '@/lib/existing/inventory'
import { campaignCityNames, isNationalCampaign, targetCommunes } from '@/lib/geo/scope'
import { namedPlaces, zoneTowns, type ZoneTowns } from '@/lib/geo/zone-towns'
import { recentQueryStats, type QueryPageStat } from '@/lib/google/performance'
import { queryTokens } from '@/lib/google/query-match'
import { readValidatedOffer } from '@/lib/offer/repository'
import { fetchSuggestionsFor, relevantSuggestions } from '@/lib/serp/suggest'
import type { SiteInventory } from '@/src/core/domain/existing/inventory'
import { KEYWORD_METRICS_TTL_DAYS, MAX_PENDING_RUNS, stopsTheSession, type KeywordMetrics } from '@/src/core/domain/keywords/planner'
import { candidateDemand, familyKey, preselect } from '@/src/core/domain/keywords/selection'
import { planRuns, researchSeeds, type ResearchSeed } from '@/src/core/domain/keywords/seeds'
import { townsOf } from '@/src/core/domain/keywords/towns'
import type { OfferProfileFields } from '@/src/core/domain/offer/profile'
import { supabaseCampaignResearchStore, type CampaignResearch, type CampaignResearchStore, type ResearchRun } from './campaign-store'
import { collectCandidates, siteQueries, tradeTest } from './candidates'
import { sortByIntent } from './grouping'
import { countPendingRuns, readKeywordMetrics } from './store'
import { buildSubjects } from './subjects'

/** Everything the research reads or asks outside its own tables. A read that fails throws: nothing here is a guess. */
export interface CampaignResearchDeps {
  store: CampaignResearchStore
  campaign(id: string): Promise<SafeCampaign | null>
  /** The sheet when it is validated. */
  offer(campaignId: string): Promise<OfferProfileFields | null>
  /** Search Console (page, query) couples over 90 days; empty when the site has none. */
  searchConsole(siteId: string, now: Date): Promise<QueryPageStat[]>
  inventory(siteId: string): Promise<SiteInventory>
  zoneTowns(campaign: SafeCampaign, offerAreas: readonly string[]): Promise<ZoneTowns>
  suggestions(queries: readonly string[], cityWords: ReadonlySet<string>): Promise<string[]>
  metrics(normalized: readonly string[]): Promise<Map<string, KeywordMetrics>>
  pendingRuns(): Promise<number>
  ask(prompt: { systemPrompt: string; userPrompt: string }): Promise<string>
  now(): Date
}

/**
 * Not the small tier of the other background tasks: with the same questions,
 * Haiku 4.5 kept the bare service names (« Paiements », « Trésorerie ») and a
 * page written from one is a page nobody asked for (24/12/2026).
 */
const SORTING_MODEL: AiModel = 'claude-sonnet'

export function defaultCampaignResearchDeps(): CampaignResearchDeps {
  return {
    store: supabaseCampaignResearchStore,
    campaign: getCampaignByIdSafe,
    offer: readValidatedOffer,
    async searchConsole(siteId, now) {
      const stats = await recentQueryStats(siteId, now)
      // Without them every subject would look uncovered, and pages of the site would be proposed again.
      if (!stats) throw new Error('Search Console illisible en base')
      return stats
    },
    inventory: loadSiteInventory,
    zoneTowns,
    async suggestions(queries, cityWords) {
      const answers = await fetchSuggestionsFor(queries)
      return answers.map((answer) => relevantSuggestions(answer, cityWords)).flatMap((answer) => [...answer.google, ...answer.bing])
    },
    async metrics(normalized) {
      return new Map((await readKeywordMetrics(normalized)).map((row) => [row.keywordNormalized, row]))
    },
    pendingRuns: countPendingRuns,
    // 60 searches and their verdicts, or the groups of the ones kept: 3 000 tokens at most. Room for a model that reasons first.
    ask: ({ systemPrompt, userPrompt }) =>
      generateJson({ systemPrompt, userPrompt, model: SORTING_MODEL, maxTokens: 8_000 }),
    now: () => new Date(),
  }
}

// ─── Asking ──────────────────────────────────────────────────────────────────

export type StartOutcome =
  | { kind: 'started'; newSearches: number; reusedSearches: number }
  | { kind: 'not_found' | 'no_offer' | 'already_running' | 'queue_full' | 'no_seed' }

export async function startCampaignResearch(campaignId: string, deps = defaultCampaignResearchDeps()): Promise<StartOutcome> {
  const { store } = deps
  const campaign = await deps.campaign(campaignId)
  if (!campaign?.site_id) return { kind: 'not_found' }
  const offer = await deps.offer(campaignId)
  if (!offer) return { kind: 'no_offer' }
  if (await store.hasActiveResearch(campaignId)) return { kind: 'already_running' }

  const now = deps.now()
  const aboutTrade = tradeTest(tradeWords(campaign, offer))
  const [requests, stats, reusable] = await Promise.all([
    store.openRequests(campaign.site_id, campaignId),
    deps.searchConsole(campaign.site_id, now),
    store.reusableRuns(now),
  ])
  const groups = researchSeeds({
    requests: requests.map(({ keyword, city }) => (city && !queryTokens(keyword).includes(queryTokens(city)[0]) ? `${keyword} ${city}` : keyword)),
    campaignKeywords: campaign.keywords,
    businessType: campaign.business_type,
    services: offer.services.map((service) => service.name),
    towns: targetCommunes(campaign.communes),
    searchConsole: siteQueries(stats, campaign.site ?? {}, aboutTrade).map(({ query }) => query),
  })
  if (groups.length === 0) return { kind: 'no_seed' }

  const { reuse, ask } = planRuns(groups, reusable)
  if (ask.length > 0 && (await deps.pendingRuns()) + ask.length > MAX_PENDING_RUNS) return { kind: 'queue_full' }

  // Two clicks at once: the second one finds the first, and queues nothing.
  const started = await store.startResearch({ campaignId, siteId: campaign.site_id, seeds: groups.flat(), reuse, ask })
  if (!started) return { kind: 'already_running' }
  console.log(`[mots-cles] recherche de la campagne ${campaignId} : ${ask.length} passage(s) demandé(s), ${reuse.length} déjà fait(s)`)
  return { kind: 'started', newSearches: ask.length, reusedSearches: reuse.length }
}

/** The words of the trade: the campaign's, and those of the services its offer sheet sells. */
function tradeWords(campaign: SafeCampaign, offer: OfferProfileFields): Set<string> {
  const cities = new Set(campaignCityNames(campaign).flatMap(queryTokens))
  const words = [...campaign.keywords, campaign.business_type ?? ''].flatMap(queryTokens)
  const services = offer.services.flatMap((service) => queryTokens(service.name)).filter((word) => word.length > 2)
  return new Set([...words, ...services].filter((word) => !cities.has(word)))
}

// ─── Asking again, a month later (MES-3) ─────────────────────────────────────

/**
 * The active campaign whose research is the oldest, when it is more than a
 * month old: one a day at most, so that the passes of a day stay free for an
 * operator who asks. The first research is always theirs; the decisions they
 * took are kept (keyword_store_research, 044).
 */
export async function refreshOldestResearch(deps = defaultCampaignResearchDeps()): Promise<string | null> {
  const before = new Date(deps.now().getTime() - KEYWORD_METRICS_TTL_DAYS * 86_400_000)
  for (const campaignId of await deps.store.campaignsToRefresh(before)) {
    const outcome = await startCampaignResearch(campaignId, deps)
    if (outcome.kind === 'started') return campaignId
    console.warn(`[mots-cles] relecture mensuelle de la campagne ${campaignId} non lancée : ${outcome.kind}`)
    if (outcome.kind === 'queue_full') return null
  }
  return null
}

// ─── Building ────────────────────────────────────────────────────────────────

/** A build is a few reads and one model call: past this, a restart cut it. */
const STALE_BUILD_MINUTES = 15
const STALE_BUILD_DETAIL = 'Rangement interrompu par un redémarrage. Relancez : les volumes déjà lus servent encore.'

/** Seeds asked to the search boxes when Google Ads measured nothing (decision 16). */
const SUGGESTION_SEEDS = 10

export interface BuildReport {
  built: string[]
  failed: string[]
  waiting: number
}

export async function buildReadyResearches(deps = defaultCampaignResearchDeps()): Promise<BuildReport> {
  const { store } = deps
  const now = deps.now()
  await store.failStaleBuilds(new Date(now.getTime() - STALE_BUILD_MINUTES * 60_000), STALE_BUILD_DETAIL)

  const report: BuildReport = { built: [], failed: [], waiting: 0 }
  // One after the other: two campaigns of a site must see each other's keywords (R3).
  for (const research of await store.searchingResearches()) {
    const runs = await store.runsOf(research.run_ids)
    if (runs.some((run) => run.status === 'pending' || run.status === 'running')) {
      report.waiting += 1
      continue
    }
    if (!(await store.claimBuilding(research.id, now))) continue
    try {
      const written = await build(research, runs, deps)
      report.built.push(research.id)
      console.log(`[mots-cles] recherche ${research.id} rangée : ${written.subjects} sujets, ${written.keywords} mots-clés`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      report.failed.push(research.id)
      console.error(`[mots-cles] recherche ${research.id} non rangée : ${message}`)
      await store.failResearch(research.id, error instanceof ResearchError ? message : BUILD_FAILED_DETAIL)
    }
  }
  return report
}

const BUILD_FAILED_DETAIL = 'Les mots-clés ont été lus mais n’ont pas pu être rangés. Relancez : les volumes déjà lus servent encore.'

/** A failure the operator can act on, in words made for the screen. */
class ResearchError extends Error {}

async function build(research: CampaignResearch, runs: readonly ResearchRun[], deps: CampaignResearchDeps) {
  const { store } = deps
  const done = runs.filter((run) => run.status === 'done')
  if (done.length === 0) throw new ResearchError(noAnswerReason(runs))
  const campaign = await deps.campaign(research.campaign_id)
  if (!campaign) throw new ResearchError('La campagne n’existe plus.')
  const offer = await deps.offer(research.campaign_id)
  if (!offer) throw new ResearchError('La fiche offre n’est plus validée : validez-la, puis relancez.')

  const now = deps.now()
  const local = !isNationalCampaign(campaign)
  const [stats, inventory, zone, decided, elsewhere] = await Promise.all([
    deps.searchConsole(research.site_id, now),
    deps.inventory(research.site_id),
    deps.zoneTowns(campaign, offer.areas),
    store.decidedSubjects(research.campaign_id),
    store.keptElsewhere(research.site_id, research.campaign_id),
  ])
  const towns = townsOf(zone.names)
  const aboutTrade = tradeTest(tradeWords(campaign, offer))
  const queries = siteQueries(stats, campaign.site ?? {}, aboutTrade)

  const seeds: ResearchSeed[] = research.seeds
  const ideas = [...new Set(done.flatMap((run) => run.keywords))]
  const candidateInput = { seeds, queries, ideas }
  const metrics = await deps.metrics([
    ...new Set(collectCandidates({ ...candidateInput, suggestions: [], metrics: new Map() }).map((candidate) => candidate.normalized)),
  ])
  let candidates = collectCandidates({ ...candidateInput, suggestions: [], metrics })
  const measured = candidates.some((candidate) => candidateDemand(candidate)?.source === 'google_ads')
  if (!measured) {
    // Google Ads refuses the trade (religion, health…): what the search boxes propose is typed for real.
    const cityWords = new Set(zone.names.flatMap(queryTokens))
    const suggestions = await deps.suggestions(seeds.slice(0, SUGGESTION_SEEDS).map((seed) => seed.keyword), cityWords)
    candidates = collectCandidates({ ...candidateInput, suggestions, metrics })
  }

  const selection = preselect({
    candidates,
    exclusions: offer.exclusions,
    ownedElsewhere: new Map(elsewhere.map(({ keyword, campaign: name }) => [familyKey(keyword, towns), name])),
    towns,
    local,
    aboutTrade,
  })
  if (selection.kept.length === 0) throw new ResearchError('Aucun mot-clé assez recherché : ajoutez des mots-clés à la campagne, puis relancez.')

  const grouping = await sortByIntent(
    { businessName: campaign.business_name, businessType: campaign.business_type, offer, places: namedPlaces(campaign, offer.areas) },
    selection.kept,
    async (prompt) => parseAiJsonObject(await deps.ask(prompt), 'tri des mots-cles')
  )
  const payload = buildSubjects(selection, grouping, { towns, local, decided, inventory, stats, brand: campaign.business_name })

  await store.note(research.id, researchNote({ asked: research.run_ids.length, done: done.length, measured, inventory, zone }))
  return store.save(research.id, payload)
}

/** The one failure the operator repairs in Google Ads, in the indexer's words (WRONG_ZONE_DETAIL, indexer/src/planner-screen.ts). */
const WRONG_ZONE = 'La zone du planificateur'

/** What Google showed is in the log and on the run (research-queue.ts): its page as text says nothing to the operator. */
function noAnswerReason(runs: readonly ResearchRun[]): string {
  const wrongZone = runs.find((run) => run.detail?.startsWith(WRONG_ZONE))?.detail
  if (wrongZone) return `${wrongZone} Relancez ensuite.`
  return runs.some((run) => run.outcome && stopsTheSession(run.outcome))
    ? 'Google a demandé de se reconnecter. Reprenez depuis Résultats, « Les pages du site dans Google », puis relancez.'
    : 'Google Ads n’a répondu à aucune des recherches. Relancez-les.'
}

/** What the operator should know before reading the list; null when nothing is missing. */
function researchNote(input: { asked: number; done: number; measured: boolean; inventory: SiteInventory; zone: ZoneTowns }): string | null {
  // A search that failed, or that was deleted with the campaign that asked for it.
  const failed = input.asked - input.done
  const notes = [
    failed > 0 ? `${failed} recherche${failed > 1 ? 's' : ''} sur ${input.asked} n’${failed > 1 ? 'ont' : 'a'} pas abouti : la liste peut être incomplète.` : '',
    input.measured ? '' : 'Google Ads ne donne aucun volume pour cette activité : la liste vient de Search Console et des suggestions de Google et Bing. Vérifiez chaque sujet.',
    input.zone.complete ? '' : 'La liste des villes de la zone n’a pas pu être lue en entier : des recherches faites dans une ville voisine peuvent être mal classées. Relancez dans quelques minutes.',
    input.inventory.freshness.state === 'blind' ? 'Les pages du site n’ont pas été lues récemment : un sujet déjà traité peut être proposé. Relancez l’analyse du site.' : '',
  ].filter(Boolean)
  return notes.length > 0 ? notes.join(' ') : null
}
