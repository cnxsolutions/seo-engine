// ─────────────────────────────────────────────────────────────────────────────
// The pages of a cycle, from the validated subjects (M5)
// SEO Engine - Planning. docs/cadrage-mots-cles.md PLAN-1, 2, 4, 6, 7
// ─────────────────────────────────────────────────────────────────────────────
//
// A page starts from a search people make. The subjects come from the campaign's
// research, validated by the operator, best score first; the client's requests
// go before them, a third of the days at most. The model never chooses what a
// page is about: the keyword, its variants, its town, its intent and its length
// are set here, and it writes the title, the address and the outline.
//
//   planPages         which subject takes which day. No model, nothing paid.
//   writePlanBriefs   the briefs of those pages, one call for a dozen of them.
//
// A subject a page of the site already carries leaves the queue, said at once
// (coverage.ts, the rule of the « Mots-clés » screen), and the next one takes
// its place. No page is ever updated, renamed or redirected (owner's decision,
// 2026-10-17). An empty queue plans nothing: no subject is made up.
//
// The search results are not read here: they are read for each page just before
// it is written (PLAN-3, lib/serp/research.ts), with its questions and its length.

import { z } from 'zod'
import { parseAiJsonObject } from '@/lib/ai/openai'
import { resolveSearchIntent } from '@/lib/ai/page-types'
import { DEFAULT_PLANNING_MODEL, generateJson } from '@/lib/ai/provider'
import { loadSiteInventory } from '@/lib/existing/inventory'
import { communeKey, resolveCityDepartment } from '@/lib/geo/departments'
import { isNationalCampaign, resolveTargetCity, targetCommunes } from '@/lib/geo/scope'
import { zoneTowns } from '@/lib/geo/zone-towns'
import { recentQueryStats, type QueryPageStat } from '@/lib/google/performance'
import { advanceRequests, listWaitingRequests } from '@/lib/keyword-requests/repository'
import { coverSubject, plannableSubjects } from '@/lib/keywords/campaign-store'
import { coverageReader, searchMatcher } from '@/lib/keywords/coverage'
import { volumeLabel } from '@/lib/keywords/labels'
import { buildOfferPlannerBlock } from '@/lib/offer/prompt-block'
import { getValidatedOffer } from '@/lib/offer/repository'
import { boundTargetLength } from '@/lib/pipeline/word-count'
import { calendarDays } from '@/lib/scheduler/editorial'
import { resolveFreeSlug, type SlugResolution } from '@/lib/seo/slug'
import { NEW_PAGE_TYPE, type Campaign, type PlanItemBrief, type SlugResolutionDto } from '@/lib/types'
import { blindInventory, normalizeInventoryPath, servesItsOwnUrl, type SiteInventory } from '@/src/core/domain/existing/inventory'
import { consumptionOrder, requestCity, requestQuota, type WaitingRequest } from '@/src/core/domain/keyword-requests/consumption'
import { normalizeKeyword } from '@/src/core/domain/keywords/planner'
import type { SearchIntent } from '@/src/core/domain/keywords/score'
import { readTowns, townForms, townsOf, type Town } from '@/src/core/domain/keywords/towns'
import type { OfferProfileFields } from '@/src/core/domain/offer/profile'
import { keywordInContext } from './distinct-angle'
import { chooseSubjects, subjectOfRequest, type CoveredSubject, type PlannableSubject, type SubjectReader } from './subject-queue'

// ─── What the planner knows of the site ──────────────────────────────────────

/**
 * Read once for a whole plan, and once for a page that joins a cycle under way
 * (a client request, a replaced subject): both are judged on the same facts.
 */
export interface PlanningKnowledge {
  campaign: Campaign
  inventory: SiteInventory
  /** Search Console (page, query) couples over 90 days; null when they could not be read. */
  stats: readonly QueryPageStat[] | null
  towns: readonly Town[]
  /** The communes a page can be written for, as they are spelled. */
  cities: readonly string[]
  /** The validated offer sheet, or null: the prompt then says nothing of it. */
  offer: OfferProfileFields | null
  /** Addresses taken: the site's, then those of the pages planned. writePlanBriefs adds to it. */
  takenPaths: Set<string>
  /** What the other pages of the cycle aim at. */
  takenKeywords: readonly string[]
}

/**
 * A source that fails never blocks a plan: the site comes back blind, Search
 * Console null, and each brief says so (degradationNotes).
 */
export async function loadPlanningKnowledge(campaign: Campaign, now = new Date()): Promise<PlanningKnowledge> {
  const offer = await getValidatedOffer(campaign.id)
  const [inventory, stats, zone] = await Promise.all([
    campaign.site_id ? loadSiteInventory(campaign.site_id) : blindInventory('', 'jamais-analyse'),
    campaign.site_id ? recentQueryStats(campaign.site_id, now).catch(() => null) : null,
    zoneTowns(campaign, offer?.areas ?? []),
  ])
  if (inventory.freshness.state !== 'fresh') {
    const { state, blindReason, ageDays } = inventory.freshness
    console.warn(
      `[plan] inventaire ${state}${blindReason ? ` (${blindReason})` : ''}${ageDays !== null ? `, ${ageDays} jour(s)` : ''} : ` +
        `${inventory.takenPaths.size} adresse(s) connue(s)`
    )
  }
  return {
    campaign,
    inventory,
    stats,
    towns: townsOf(zone.names),
    cities: zone.cities,
    offer,
    takenPaths: new Set(inventory.takenPaths),
    takenKeywords: [],
  }
}

/** The same knowledge with the briefs of the cycle under way: their addresses and their searches are taken. */
export function withCycleBriefs(knowledge: PlanningKnowledge, items: readonly PlanItemBrief[]): PlanningKnowledge {
  const pages = items.filter((item) => (item.action?.kind ?? 'create') === 'create')
  const paths = pages.map((item) => normalizeInventoryPath(item.proposed_slug)).filter((path) => path && path !== '/')
  return {
    ...knowledge,
    takenPaths: new Set([...knowledge.takenPaths, ...paths]),
    takenKeywords: [...knowledge.takenKeywords, ...pages.map((item) => item.target_keyword).filter(Boolean)],
  }
}

/** Reads the site's titles and searches once, then answers for every subject. */
export function planningReader({ inventory, stats, towns, campaign }: PlanningKnowledge): SubjectReader {
  return {
    sameSearch: searchMatcher(towns),
    coverageOf: coverageReader({ inventory, stats: stats ?? [], towns, brand: campaign.business_name }),
  }
}

// ─── Which subject takes which day ───────────────────────────────────────────

/** One page to write: its search, its town, and the validated subject it serves. */
export interface PlannedPage {
  /** `YYYY-MM-DD` */
  day: string
  keyword: string
  /** Empty on a national campaign. */
  city: string
  /** Null for a client request no research knows. */
  subject: PlannableSubject | null
  requestId?: string
}

/** A subject names its town, or it is written for the campaign's main one. */
export function pageOfSubject(knowledge: PlanningKnowledge, day: string, subject: PlannableSubject): PlannedPage {
  const { towns } = readTowns(subject.main_keyword, knowledge.towns)
  const named = knowledge.cities.find((city) => towns.includes(normalizeKeyword(city)))
  return { day, keyword: subject.main_keyword, city: resolveTargetCity(knowledge.campaign, named), subject }
}

export type RequestDecision =
  | { kind: 'write'; page: PlannedPage }
  | { kind: 'covered'; reasons: string[]; subject: CoveredSubject | null }
  /** Another page of the cycle already answers it. */
  | { kind: 'taken'; by: string }

/**
 * A client request, measured like any subject (PLAN-7). It keeps the client's
 * words, and takes with it the subject of the research that asks the same
 * search in the same town, validated or not: the client has decided.
 */
export function decideRequest(input: {
  request: Pick<WaitingRequest, 'id' | 'keyword' | 'city'>
  day: string
  queue: readonly PlannableSubject[]
  taken: readonly string[]
  knowledge: PlanningKnowledge
  reader: SubjectReader
}): RequestDecision {
  const { request, queue, knowledge, reader } = input
  const { campaign, towns } = knowledge
  const wanted = isNationalCampaign(campaign) ? null : requestCity(request, targetCommunes(campaign.communes))
  const city = resolveTargetCity(campaign, wanted)
  const inTown = (town: string | null) => keywordInContext(request.keyword, town ?? '', townForms(towns))

  const sameTowns = (a: string, b: string) => readTowns(a, towns).towns.join('|') === readTowns(b, towns).towns.join('|')
  const asks = (keyword: string) => subjectOfRequest(keyword, queue, (a, b) => sameTowns(a, b) && reader.sameSearch(a, b))
  // Without a town, the request is written for the campaign's main one: its subject counts too.
  const subject = asks(inTown(wanted)) ?? asks(inTown(city))

  const keyword = inTown(city)
  const by = input.taken.find((other) => reader.sameSearch(other, keyword))
  if (by) return { kind: 'taken', by }

  const { coveredBy, evidence } = reader.coverageOf({ main: keyword, variants: subject?.variants ?? [] })
  if (coveredBy) return { kind: 'covered', reasons: evidence, subject: subject && { subject, path: coveredBy, evidence } }
  return { kind: 'write', page: { day: input.day, keyword: request.keyword, city, subject, requestId: request.id } }
}

export interface PagePlan {
  pages: PlannedPage[]
  coveredSubjects: CoveredSubject[]
  coveredRequests: Array<{ id: string; reasons: string[] }>
}

/** The client's requests first, a third of the days at most, then the best subjects of the queue. */
export function planPages(input: {
  days: readonly string[]
  queue: readonly PlannableSubject[]
  requests: readonly WaitingRequest[]
  knowledge: PlanningKnowledge
}): PagePlan {
  const { days, queue, knowledge } = input
  const reader = planningReader(knowledge)
  const plan: PagePlan = { pages: [], coveredSubjects: [], coveredRequests: [] }
  const taken = [...knowledge.takenKeywords]
  const used = new Set<string>()

  const quota = requestQuota(days.length)
  for (const request of consumptionOrder(input.requests)) {
    if (plan.pages.length >= quota) break
    const free = queue.filter((subject) => !used.has(subject.id))
    const decision = decideRequest({ request, day: days[plan.pages.length], queue: free, taken, knowledge, reader })
    if (decision.kind === 'covered') {
      plan.coveredRequests.push({ id: request.id, reasons: decision.reasons })
      if (decision.subject) {
        plan.coveredSubjects.push(decision.subject)
        used.add(decision.subject.subject.id)
      }
    }
    if (decision.kind === 'write') {
      plan.pages.push(decision.page)
      taken.push(keywordInContext(decision.page.keyword, decision.page.city, townForms(knowledge.towns)))
      if (decision.page.subject) used.add(decision.page.subject.id)
    }
  }

  const { chosen, covered } = chooseSubjects({
    queue: queue.filter((subject) => !used.has(subject.id)),
    count: days.length - plan.pages.length,
    taken,
    reader,
  })
  plan.coveredSubjects.push(...covered)
  for (const subject of chosen) plan.pages.push(pageOfSubject(knowledge, days[plan.pages.length], subject))
  return plan
}

// ─── A whole cycle ───────────────────────────────────────────────────────────

export type BriefPlan =
  /** `days`: how many the calendar had. More days than pages: the queue ran out. */
  | { kind: 'planned'; items: PlanItemBrief[]; days: number }
  /** No publishing day in the cycle: manual frequency, or a cycle too short. */
  | { kind: 'no_day' }
  /** Nothing validated is left, and no client request waits (PLAN-4). */
  | { kind: 'no_subject' }

export async function generateBriefPlan({ campaign, cycleDays }: { campaign: Campaign; cycleDays: number }): Promise<BriefPlan> {
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const days = calendarDays(campaign, tomorrow, cycleDays)
  if (days.length === 0) return { kind: 'no_day' }

  const { queue, requests } = await readQueue(campaign.id)
  if (!hasSomethingToPlan({ queue, requests })) return { kind: 'no_subject' }

  const knowledge = await loadPlanningKnowledge(campaign)
  const plan = planPages({ days, queue, requests, knowledge })
  await settleCovered(campaign.id, plan)
  if (plan.pages.length === 0) return { kind: 'no_subject' }

  console.log(
    `[plan] ${plan.pages.length} page(s) pour ${days.length} jour(s) : ` +
      `${plan.pages.filter((page) => page.requestId).length} demande(s) du client, ${plan.coveredSubjects.length} sujet(s) déjà couvert(s)`
  )
  return { kind: 'planned', items: await writePlanBriefs(knowledge, plan.pages), days: days.length }
}

interface CampaignQueue {
  queue: PlannableSubject[]
  requests: WaitingRequest[]
}

/** Throws when the subjects cannot be read: a plan never falls back on a guess. */
async function readQueue(campaignId: string): Promise<CampaignQueue> {
  const [queue, requests] = await Promise.all([
    plannableSubjects(campaignId, { atCycleStart: true }),
    // The requests stay waiting when they cannot be read: nothing is lost.
    listWaitingRequests(campaignId).catch((error: unknown) => {
      console.warn(`[plan] demandes du client illisibles, plan écrit sans elles : ${error instanceof Error ? error.message : error}`)
      return []
    }),
  ])
  return { queue, requests }
}

const hasSomethingToPlan = ({ queue, requests }: CampaignQueue) => requests.length > 0 || queue.some((subject) => subject.validated)

/** Three small reads: is it worth reading the site and writing briefs for this campaign? */
export async function campaignCanPlan(campaignId: string): Promise<boolean> {
  return hasSomethingToPlan(await readQueue(campaignId))
}

/** What a page of the site already carries is said now, whatever becomes of the plan. Never stops it. */
async function settleCovered(campaignId: string, plan: PagePlan): Promise<void> {
  const settled = await Promise.allSettled([
    ...plan.coveredSubjects.map(({ subject, path, evidence }) => coverSubject(campaignId, subject.id, path, evidence)),
    advanceRequests(plan.coveredRequests.map(coveredRequestChange)),
  ])
  for (const result of settled) {
    if (result.status === 'rejected') {
      console.error('[plan] sujet couvert non enregistré :', result.reason instanceof Error ? result.reason.message : result.reason)
    }
  }
}

/** The change a waiting request takes when a page already answers it. */
export function coveredRequestChange({ id, reasons }: { id: string; reasons: readonly string[] }) {
  return { id, from: 'deferred' as const, status: 'covered' as const, reason_code: 'PLAN_GUARD', reasons: [...reasons] }
}

// ─── The briefs ──────────────────────────────────────────────────────────────

/** A dozen briefs hold in one answer with room to spare; thirty would be cut, and all of them lost. */
const BRIEFS_PER_CALL = 12

/** Pages of the site shown to the model as link targets. */
const LINKABLE_PAGES = 60

/** Real searches kept on a brief: the most searched variants of its subject. */
const MAX_SECONDARY_KEYWORDS = 12

/**
 * The briefs of these pages, in order. An address that cannot be freed makes
 * its page a « skip » item with its reason, never a `-2`.
 */
export async function writePlanBriefs(knowledge: PlanningKnowledge, pages: readonly PlannedPage[]): Promise<PlanItemBrief[]> {
  const { campaign } = knowledge
  const cities = [...new Set(pages.map((page) => page.city).filter(Boolean))]
  const departments = new Map(
    await Promise.all(cities.map(async (city) => [communeKey(city), await resolveCityDepartment(campaign, city)] as const))
  )

  const items: PlanItemBrief[] = []
  for (let start = 0; start < pages.length; start += BRIEFS_PER_CALL) {
    const batch = pages.slice(start, start + BRIEFS_PER_CALL)
    const answers = await askBriefs(buildPrompt({ knowledge, pages: batch, departments }))
    batch.forEach((page, index) => {
      items.push(briefOf({ knowledge, page, answer: answers.get(index + 1) ?? {}, index: start + index, department: departments.get(communeKey(page.city)) ?? '' }))
    })
  }
  return items
}

const Line = z.string().trim().min(1).optional().catch(undefined)
const Lines = z.array(z.string().trim().min(1)).min(1).optional().catch(undefined)
const BriefAnswer = z.object({
  creneau: z.coerce.number().int().positive(),
  proposed_title: Line,
  proposed_slug: Line,
  page_goal: Line,
  outline: Lines,
  seo_rules: Lines,
  required_entities: Lines,
  internal_link_targets: Lines,
})
type BriefAnswer = Partial<z.infer<typeof BriefAnswer>>

/**
 * The model's answers by page number. An unreadable answer leaves the briefs to
 * their own words: the subject is real either way. A model that cannot be
 * reached throws: it is a breakdown, not an empty plan.
 */
async function askBriefs(userPrompt: string): Promise<Map<number, BriefAnswer>> {
  const raw = await generateJson({
    systemPrompt: `Tu es un stratège SEO senior. Tu prépares des briefs éditoriaux qu'une autre IA rédigera plus tard.
Tu ne rédiges jamais la page, tu ne fournis jamais de HTML, et tu réponds uniquement en JSON valide.`,
    userPrompt,
    model: DEFAULT_PLANNING_MODEL,
    maxTokens: 7_000,
    temperature: 0.45,
    standIn: true,
  })
  try {
    const { items } = parseAiJsonObject<{ items?: unknown }>(raw, 'briefs du plan')
    const answers = (Array.isArray(items) ? items : []).flatMap((item) => {
      const answer = BriefAnswer.safeParse(item)
      return answer.success ? [[answer.data.creneau, answer.data] as const] : []
    })
    return new Map(answers)
  } catch (error) {
    console.warn(`[plan] réponse illisible, briefs réduits à leur sujet : ${error instanceof Error ? error.message : error}`)
    return new Map()
  }
}

/** Exported for its tests: only the call to the model is not pure. */
export function buildPrompt({ knowledge, pages, departments }: {
  knowledge: PlanningKnowledge
  pages: readonly PlannedPage[]
  /** By communeKey. */
  departments: ReadonlyMap<string, string>
}): string {
  const { campaign, inventory, offer } = knowledge
  const national = isNationalCampaign(campaign)
  const existing = inventory.entries.filter(servesItsOwnUrl).slice(0, LINKABLE_PAGES)
  const asked = pages.map((page, index) => ({
    creneau: index + 1,
    mot_cle: page.keyword,
    variantes: page.subject?.variants.slice(0, MAX_SECONDARY_KEYWORDS) ?? [],
    intention: intentOf(page),
    ...(page.city ? { ville: page.city, departement: departments.get(communeKey(page.city)) || undefined } : {}),
  }))

  return `
Entreprise :
- Activité : ${campaign.business_type}
- Nom : ${campaign.business_name}
- Site : ${campaign.site?.url || ''}
${national
  ? `- Portée : NATIONALE. L'entreprise vend dans toute la France : aucun titre, aucune adresse ne contient de ville.`
  : `- Portée : locale. Chaque page est écrite pour la ville de son créneau, jamais pour une autre.`}
${buildOfferPlannerBlock(offer)}
Pages déjà en ligne sur le site (jamais réécrites, jamais concurrencées ; ce sont les seules cibles de liens) :
${existing.map((entry) => `- ${normalizeInventoryPath(entry.path)}${entry.title ? ` : ${entry.title}` : ''}`).join('\n') || '- aucune connue'}

Pages à préparer. Le mot-clé de chacune est une recherche que des gens font vraiment, choisie par l'entreprise ou
demandée par elle ; les variantes sont d'autres façons de poser la même question :
${JSON.stringify(asked, null, 1)}

Pour chaque créneau, un brief de la page NEUVE qui répond à cette recherche. Un item par créneau, avec son numéro.

Règles :
1. Le sujet est fixé : la page répond à mot_cle, pas à un sujet voisin, plus large ou plus vendeur.
2. proposed_title : 50 à 65 caractères, en français correct, avec les mots de mot_cle. Aucune promesse que la
   page ne pourra pas prouver.
3. proposed_slug : ce que la page traite, en 7 mots au plus, sans année ni mot vide, et jamais une adresse de la
   liste ci-dessus.
4. page_goal : ce que le lecteur sait ou peut faire après sa lecture, en une phrase.
5. outline : les H2 et H3 attendus, écrits pour le lecteur : ce qu'il veut savoir, dans l'ordre où il se le
   demande. Sa forme suit l'intention : un service se présente, une question reçoit d'abord sa réponse, un choix
   se compare. Jamais une tâche de référencement (« Maillage interne vers… », « Mots-clés à cibler ») : la page
   publiée en ferait un titre visible.
6. seo_rules : les contraintes propres à cette page. Aucune ne demande de placer un mot-clé tel quel, ni
   d'énumérer des lieux.
7. required_entities : 3 à 5 au plus, celles dont la page a besoin pour être utile (une norme, un organisme, un
   matériau, la commune). Chacune devra être citée dans le texte : une liste de quartiers deviendrait une
   énumération plaquée.
8. internal_link_targets : 1 à 4 adresses de la liste des pages en ligne, celles qui aident ce lecteur. Aucune
   autre adresse.

Réponds avec ce JSON :
{
  "items": [
    {
      "creneau": 1,
      "proposed_title": "…",
      "proposed_slug": "…",
      "page_goal": "…",
      "outline": ["H2: …", "H3: …"],
      "seo_rules": ["…"],
      "required_entities": ["…"],
      "internal_link_targets": ["/…"]
    }
  ]
}`.trim()
}

/** How the writer names what the reader wants. Someone who looks in a town wants a provider there. */
const INTENTS: Readonly<Record<SearchIntent, string>> = {
  transactional: 'transactionnelle',
  local: 'transactionnelle',
  commercial: 'commerciale',
  informational: 'informationnelle',
}

function intentOf(page: PlannedPage): string {
  return page.subject ? INTENTS[page.subject.intent] : resolveSearchIntent(undefined, page.keyword)
}

/** What the model wrote, held to what the subject says. Reserves the page's address. */
function briefOf(input: {
  knowledge: PlanningKnowledge
  page: PlannedPage
  answer: BriefAnswer
  index: number
  department: string
}): PlanItemBrief {
  const { knowledge, page, answer, department } = input
  const { campaign, inventory, takenPaths } = knowledge
  const entities = answer.required_entities ?? [page.city, department].filter(Boolean)
  const known = new Set(inventory.entries.map((entry) => normalizeInventoryPath(entry.path)))

  const resolution = resolveFreeSlug(
    { proposed: answer.proposed_slug, focusKeyword: page.keyword, title: answer.proposed_title, city: page.city, businessType: campaign.business_type },
    takenPaths,
    [...new Set([entities[0] ?? '', campaign.business_type].filter(Boolean))]
  )
  const collision = resolution.status === 'collision'
  if (!collision) takenPaths.add(`/${resolution.slug}`)

  const brief: PlanItemBrief = {
    id: globalThis.crypto.randomUUID(),
    scheduled_date: page.day,
    page_type: NEW_PAGE_TYPE,
    priority: collision ? 'low' : input.index < 2 ? 'high' : 'medium',
    target_city: page.city,
    target_keyword: page.keyword,
    secondary_keywords: page.subject?.variants.slice(0, MAX_SECONDARY_KEYWORDS) ?? [],
    search_intent: intentOf(page),
    proposed_title: answer.proposed_title ?? capitalized(page.keyword),
    proposed_slug: collision ? '' : resolution.slug,
    page_goal: answer.page_goal ?? `Répondre à la recherche « ${page.keyword} ».`,
    outline: answer.outline ?? ['H2: Le besoin, en pratique', 'H2: Méthode et critères de choix', 'H2: Questions fréquentes'],
    seo_rules: answer.seo_rules ?? [],
    required_entities: entities,
    internal_link_targets: (answer.internal_link_targets ?? []).map(normalizeInventoryPath).filter((path) => known.has(path)),
    competitor_insights: [],
    // The length of the pages that rank decides on the day (resolveGenerationLength).
    estimated_word_count: collision ? 0 : boundTargetLength(campaign.target_length),
    rationale: '',
    ...(page.subject
      ? {
          subject_id: page.subject.id,
          search_volume: { volume_low: page.subject.volume_low, volume_high: page.subject.volume_high, volume_source: page.subject.volume_source },
        }
      : {}),
    ...(page.requestId ? { client_request_id: page.requestId } : {}),
  }

  if (collision) {
    const reason = `L’adresse ${resolution.occupiedBy} est déjà prise sur le site, et rien ne distingue assez cette page pour lui en donner une autre.`
    return { ...brief, rationale: reason, action: { kind: 'skip', reasons: [reason] } }
  }
  return {
    ...brief,
    rationale: [originNote(page), ...degradationNotes(knowledge)].join(' '),
    action: { kind: 'create', slug: slugDtoFor(resolution, inventory) },
  }
}

function originNote({ subject, requestId }: PlannedPage): string {
  const demand = subject ? `${volumeLabel(subject)}, score ${subject.score}` : 'aucune recherche mesurée'
  return `${requestId ? 'Demande du client' : 'Sujet validé'} : ${demand}.`
}

/** A plan made without one of its sources says so: read alone, it would pass for a measured one. */
function degradationNotes({ inventory, stats }: PlanningKnowledge): string[] {
  const { state, ageDays } = inventory.freshness
  return [
    stats === null ? 'Search Console n’a pas pu être lue : seules les pages du site ont été comparées.' : '',
    state === 'blind' ? 'Les pages du site n’ont pas pu être lues : une page peut déjà traiter ce sujet.' : '',
    state === 'stale' ? `Les pages du site ont été lues ${ageDays === null ? 'il y a longtemps' : `il y a ${ageDays} jours`} : une page publiée depuis peut manquer.` : '',
  ].filter(Boolean)
}

/**
 * What the address resolution may promise: on a blind inventory, « free » would
 * certify a check that did not happen, and the screen must not show it green.
 */
function slugDtoFor(resolution: Exclude<SlugResolution, { status: 'collision' }>, inventory: SiteInventory): SlugResolutionDto {
  if (inventory.freshness.state === 'blind') {
    return { status: 'unverified', reason: 'Les adresses du site n’ont pas pu être lues : celle-ci n’a pas été vérifiée.' }
  }
  return resolution.status === 'disambiguated'
    ? { status: 'disambiguated', from: resolution.from, token: resolution.token }
    : { status: 'free' }
}

function capitalized(keyword: string): string {
  return `${keyword.charAt(0).toUpperCase()}${keyword.slice(1)}`
}
