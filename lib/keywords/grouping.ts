// ─────────────────────────────────────────────────────────────────────────────
// Sorting a campaign's keywords by intent — two questions to the model (M4, MOT-5, MOT-6)
// SEO Engine - The prompts, and the reading of the answers, which trusts nothing.
// ─────────────────────────────────────────────────────────────────────────────
//
// The model judges what rules cannot: whether the person behind a search could
// become a client, then which searches expect the same page.
//
//   1. judge   every search on its own, a batch at a time: kept, or set aside
//              with a reason;
//   2. group   the ones kept.
//
// Both were one question until the first real sorting (24/12/2026): asked to
// place 300 numbers at once, the model grouped by shared word (123 searches
// about Klarna, PayPal and Amazon became one page of a software for mosques)
// and slipped in its numbers (« procès verbal d'association » among them).
//
// It answers with the searches themselves, never with their numbers: a slip
// then matches nothing instead of moving another keyword. It still cannot invent
// one (TYP-7): a text that is not on the list is ignored, one used twice stays
// where it came first, one forgotten is discarded as « non classé », said as
// such. The shape of the subjects — towns, main keyword, merges — is the
// code's (subjects.ts).

import { normalizeKeyword } from '@/src/core/domain/keywords/planner'
import type { OfferProfileFields } from '@/src/core/domain/offer/profile'
import { SEARCH_INTENTS, type SearchIntent } from '@/src/core/domain/keywords/score'
import { candidateDemand, MODEL_DISCARD_REASONS, type DiscardReason, type Family } from '@/src/core/domain/keywords/selection'

export interface GroupingContext {
  businessName: string
  businessType: string
  offer: Pick<OfferProfileFields, 'services' | 'exclusions'>
  /** The places of a local campaign, as typed: communes and departments. Empty for a national one. */
  places: readonly string[]
}

/** One subject as the model sees it: families of the list, the first one its main. */
export interface RawGroup {
  families: Family[]
  intent: SearchIntent
  /** The group its page would hang from, or null. */
  parent: RawGroup | null
}

export interface Grouping {
  groups: RawGroup[]
  discarded: Array<{ family: Family; reason: DiscardReason }>
}

const number = new Intl.NumberFormat('fr-FR')

/** « 100 à 1 000 », « au moins 150 », « sans mesure ». */
export function demandLabel(family: Family): string {
  const demand = candidateDemand(family.lead)
  if (!demand) return 'sans mesure'
  if (demand.source === 'search_console') return `au moins ${number.format(demand.low)}`
  return demand.low === demand.high ? number.format(demand.low) : `${number.format(demand.low)} à ${number.format(demand.high)}`
}

export interface Prompt {
  systemPrompt: string
  userPrompt: string
}

/** Searches judged in one call: few enough to be read one by one, and for the answer never to be cut. */
export const JUDGED_PER_CALL = 60

const KEEP = 'garde'

const SYSTEM_PROMPT =
  'Tu es un consultant SEO francais. Tu tries des recherches Google pour une entreprise, sans rien inventer. Tu reponds uniquement en JSON valide.'

const lines = (items: readonly string[]) => (items.length > 0 ? items.map((item) => `- ${item}`).join('\n') : '- (rien de precise)')

const searchList = (families: readonly Family[]) => families.map((family) => `- ${family.lead.keyword} (${demandLabel(family)})`).join('\n')

function describeBusiness({ businessName, businessType, offer }: GroupingContext): string {
  return `Entreprise : ${businessName} (${businessType}).

## Ce qu'elle vend
${lines(offer.services.map((service) => [service.name, service.audience && `pour ${service.audience}`, service.description].filter(Boolean).join(' — ')))}`
}

export function buildJudgingPrompt(context: GroupingContext, families: readonly Family[]): Prompt {
  const zone = context.places.length > 0
    ? `Locale : ${context.places.join(', ')}. Une ville situee dans un departement de cette liste est dans la zone.
Toute autre ville, tout autre departement est hors zone. Une recherche sans ville n'est PAS hors zone.`
    : 'Nationale : toute la France. Une recherche qui nomme une ville ou un departement est hors zone.'

  const userPrompt = `${describeBusiness(context)}

## Ce qu'elle ne fait pas
${lines(context.offer.exclusions)}

## Sa zone
${zone}

## Les recherches faites sur Google, avec leur nombre par mois en France
${searchList(families)}

## Ce que tu fais
Juge chaque recherche separement, dans l'ordre de la liste. Pour chacune, demande-toi QUI la tape et ce que cette
personne veut trouver. Garde-la seulement si les deux sont vrais :
- cette personne peut etre un client de l'entreprise, tel que decrit apres « pour » ;
- elle cherche ce que l'entreprise vend, ou la reponse a une question que ce client se pose dans l'activite meme que
  l'entreprise l'aide a faire.

Un mot en commun avec un service ne suffit pas : le nom d'un service est une etiquette, pas une recherche. Pour un
logiciel qui tient la caisse d'associations, « credit de tresorerie entreprise » vient d'un dirigeant qui veut un pret.
Dans le doute, ecarte.

Le verdict de chaque recherche :
- "${KEEP}" : les deux conditions sont vraies ;
- "hors-offre" : une autre personne, ou un autre besoin (y compris emploi, formation, gratuit, demarche administrative) ;
- "exclu" : dans ce qu'elle ne fait pas ;
- "marque" : le nom d'une autre entreprise, d'un logiciel ou d'un produit d'un autre ;
- "langue" : pas en francais ;
- "hors-zone" : voir sa zone ;
- "vague" : un mot trop large pour savoir ce que la personne cherche.

Reponds en JSON : une ligne par recherche, recopiee telle quelle sans son nombre, puis son verdict.
{"verdicts":[["premiere recherche","${KEEP}"],["deuxieme recherche","hors-offre"]]}`

  return { systemPrompt: SYSTEM_PROMPT, userPrompt }
}

export function buildGroupingPrompt(context: GroupingContext, families: readonly Family[]): Prompt {
  const userPrompt = `${describeBusiness(context)}

## Les recherches de ses clients sur Google, avec leur nombre par mois en France
${searchList(families)}

## Ce que tu fais
Range chaque recherche dans un groupe, une seule fois. Aucune ne reste de cote.

1. Un groupe = une page. Reunis les recherches pour lesquelles un internaute attend la MEME page : synonymes, metier et
   prestation nommes autrement, avec ou sans « prix » quand la page donnerait les deux. Separe ce qui demande une autre
   page : une autre prestation, un autre besoin, une autre ville. Un mot en commun ne suffit pas.
2. "k" : les recherches du groupe, recopiees telles quelles sans leur nombre, la plus representative en premier.
3. "intent" : "transactional" (veut acheter ou faire faire : devis, tarif, entreprise, agence), "local" (la meme chose
   dans une ville nommee), "commercial" (compare avant d'acheter : meilleur, avis, comparatif), "informational" (veut
   comprendre ou faire soi-meme).
4. "parent" : la premiere recherche du groupe plus large dont la page renverrait vers celle-ci, ou null.

Reponds en JSON :
{"groups":[{"k":["une recherche","une autre"],"intent":"transactional","parent":null},{"k":["une troisieme"],"intent":"informational","parent":"une recherche"}]}`

  return { systemPrompt: SYSTEM_PROMPT, userPrompt }
}

/** The searches of an answer, held to the list it was given: each one taken once. */
function reader(families: readonly Family[]) {
  const listed = new Map(families.map((family) => [family.lead.normalized, family]))
  const left = new Set(families)
  const find = (value: unknown): Family | null => (typeof value === 'string' && listed.get(normalizeKeyword(value))) || null
  return {
    find,
    left,
    take(value: unknown): Family | null {
      const family = find(value)
      return family && left.delete(family) ? family : null
    },
  }
}

const listOf = (root: unknown, name: string): unknown[] => {
  const value = isRecord(root) ? root[name] : null
  return Array.isArray(value) ? value : []
}

const forgotten = (families: Iterable<Family>): Grouping['discarded'] => [...families].map((family) => ({ family, reason: 'non-classe' }))

const NOTHING_USABLE = "L'IA n'a rendu aucune recherche de la liste."

export function readJudging(answer: unknown, families: readonly Family[]): { kept: Family[]; discarded: Grouping['discarded'] } {
  const { take, left } = reader(families)
  const kept: Family[] = []
  const discarded: Grouping['discarded'] = []
  for (const line of listOf(answer, 'verdicts')) {
    if (!Array.isArray(line)) continue
    const reason = MODEL_DISCARD_REASONS.find((known) => known === line[1])
    // A verdict it made up is no verdict: the search is left aside, said as such.
    if (!reason && line[1] !== KEEP) continue
    const family = take(line[0])
    if (!family) continue
    if (reason) discarded.push({ family, reason })
    else kept.push(family)
  }
  if (left.size === families.length && families.length > 0) throw new Error(NOTHING_USABLE)
  return { kept, discarded: [...discarded, ...forgotten(left)] }
}

export function readGrouping(answer: unknown, families: readonly Family[]): Grouping {
  const { take, find, left } = reader(families)
  const read: Array<{ group: RawGroup; rawParent: unknown }> = []
  for (const item of listOf(answer, 'groups').filter(isRecord)) {
    const members = (Array.isArray(item.k) ? item.k : []).map(take).filter((family): family is Family => family !== null)
    if (members.length === 0) continue
    const intent = SEARCH_INTENTS.find((known) => known === item.intent) ?? 'informational'
    read.push({ group: { families: members, intent, parent: null }, rawParent: item.parent })
  }
  if (read.length === 0 && families.length > 0) throw new Error(NOTHING_USABLE)

  const groupOf = new Map(read.flatMap(({ group }) => group.families.map((family) => [family, group] as const)))
  for (const { group, rawParent } of read) {
    const family = find(rawParent)
    const parent = family && groupOf.get(family)
    group.parent = parent && parent !== group ? parent : null
  }
  return { groups: read.map(({ group }) => group), discarded: forgotten(left) }
}

/** The two questions, in order. `ask` gives back the parsed JSON of an answer. */
export async function sortByIntent(
  context: GroupingContext,
  families: readonly Family[],
  ask: (prompt: Prompt) => Promise<unknown>
): Promise<Grouping> {
  const batches: Family[][] = []
  for (let start = 0; start < families.length; start += JUDGED_PER_CALL) batches.push(families.slice(start, start + JUDGED_PER_CALL))

  const judged = await Promise.all(batches.map(async (batch) => readJudging(await ask(buildJudgingPrompt(context, batch)), batch)))
  const kept = judged.flatMap((batch) => batch.kept)
  const discarded = judged.flatMap((batch) => batch.discarded)
  // Nobody to write for among these searches: that is an answer, not a failure.
  if (kept.length === 0) return { groups: [], discarded }

  const { groups, discarded: unplaced } = readGrouping(await ask(buildGroupingPrompt(context, kept)), kept)
  return { groups, discarded: [...discarded, ...unplaced] }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
