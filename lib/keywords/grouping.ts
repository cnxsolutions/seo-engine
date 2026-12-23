// ─────────────────────────────────────────────────────────────────────────────
// Grouping a campaign's keywords by intent — one model call (M4, MOT-5, MOT-6)
// SEO Engine - The prompt, and the reading of its answer, which trusts nothing.
// ─────────────────────────────────────────────────────────────────────────────
//
// The model judges what rules cannot: which searches expect the same page,
// what the searcher wants, what the validated offer sheet does not sell. It is
// given numbered keywords and answers with numbers: it cannot invent a keyword
// (TYP-7), reword one, or be cut short by copying three hundred of them back
// (40 truncated answers in the audit, A.1).
//
// What it says is then held to the list: an unknown number is ignored, one used
// twice stays where it came first, one forgotten is discarded as « non classé »,
// said as such. The shape of the subjects — towns, main keyword, merges — is
// the code's (subjects.ts).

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

export function buildGroupingPrompt(context: GroupingContext, families: readonly Family[]): { systemPrompt: string; userPrompt: string } {
  const { offer } = context
  const lines = (items: readonly string[]) => (items.length > 0 ? items.map((item) => `- ${item}`).join('\n') : '- (rien de precise)')
  const zone = context.places.length > 0
    ? `Locale : ${context.places.join(', ')}. Une ville situee dans un departement de cette liste est dans la zone.
Toute autre ville, tout autre departement est hors zone. Un mot-cle sans ville n'est PAS hors zone.`
    : "Nationale : toute la France. Un mot-cle qui nomme une ville ou un departement est hors zone."

  const userPrompt = `Entreprise : ${context.businessName} (${context.businessType}).

## Ce qu'elle vend
${lines(offer.services.map((service) => [service.name, service.audience && `pour ${service.audience}`, service.description].filter(Boolean).join(' — ')))}

## Ce qu'elle ne fait pas
${lines(offer.exclusions)}

## Sa zone
${zone}

## Les recherches faites sur Google, numerotees, avec leur nombre par mois en France
${families.map((family, index) => `${index + 1}. ${family.lead.keyword} (${demandLabel(family)})`).join('\n')}

## Ce que tu fais
Range chaque numero une seule fois : dans un groupe, ou parmi les ecartes.

1. Un groupe = une page. Reunis les recherches pour lesquelles un internaute attend la MEME page : synonymes, metier et
   prestation nommes autrement, avec ou sans « prix » quand la page donnerait les deux. Separe ce qui demande une autre
   page : une autre prestation, un autre besoin, une autre ville.
2. "k" : les numeros du groupe, le plus representatif en premier.
3. "intent" : "transactional" (veut acheter ou faire faire : devis, tarif, entreprise, agence), "local" (la meme chose
   dans une ville nommee), "commercial" (compare avant d'acheter : meilleur, avis, comparatif), "informational" (veut
   comprendre ou faire soi-meme).
4. "parent" : le premier numero du groupe plus large dont la page renverrait vers celle-ci, ou null.
5. N'ecarte que ce qui ne peut pas amener un client a cette entreprise :
   - "hors-offre" : elle ne vend rien qui y reponde (y compris emploi, formation, fourniture seule, gratuit) ;
   - "exclu" : dans ce qu'elle ne fait pas ;
   - "marque" : nom d'une autre entreprise, d'un logiciel ou d'un produit d'un autre ;
   - "langue" : pas en francais ;
   - "hors-zone" : voir sa zone ;
   - "vague" : on ne sait pas ce que la personne cherche.

Reponds en JSON, avec les numeros seulement :
{"groups":[{"k":[12,45],"intent":"local","parent":3}],"discarded":{"hors-offre":[7,8],"marque":[21]}}`

  return {
    systemPrompt:
      'Tu es un consultant SEO francais. Tu ranges des recherches Google en pages a ecrire pour une entreprise, sans rien inventer. Tu reponds uniquement en JSON valide.',
    userPrompt,
  }
}

/** The answer, held to the numbered list it was given. */
export function readGrouping(answer: unknown, families: readonly Family[]): Grouping {
  const used = new Set<number>()
  const take = (value: unknown): Family | null => {
    const index = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
    if (!Number.isInteger(index) || index < 1 || index > families.length || used.has(index)) return null
    used.add(index)
    return families[index - 1]
  }
  const takeAll = (value: unknown) => (Array.isArray(value) ? value : []).map(take).filter((family): family is Family => family !== null)

  const root = isRecord(answer) ? answer : {}
  const read: Array<{ group: RawGroup; rawParent: unknown }> = []
  for (const item of (Array.isArray(root.groups) ? root.groups : []).filter(isRecord)) {
    const members = takeAll(item.k)
    if (members.length === 0) continue
    const intent = SEARCH_INTENTS.find((known) => known === item.intent) ?? 'informational'
    read.push({ group: { families: members, intent, parent: null }, rawParent: item.parent })
  }
  const groupOf = new Map(read.flatMap(({ group }) => group.families.map((family) => [family, group] as const)))
  for (const { group, rawParent } of read) {
    const parentFamily = rawParent === null || rawParent === undefined ? undefined : families[Number(rawParent) - 1]
    const parent = parentFamily ? groupOf.get(parentFamily) : undefined
    group.parent = parent && parent !== group ? parent : null
  }

  const discarded: Grouping['discarded'] = []
  const reasons = isRecord(root.discarded) ? root.discarded : {}
  for (const reason of MODEL_DISCARD_REASONS) {
    for (const family of takeAll(reasons[reason])) discarded.push({ family, reason })
  }
  // Every search set aside is an answer; none placed anywhere is not.
  if (used.size === 0 && families.length > 0) throw new Error("L'IA n'a rendu aucun numero exploitable.")
  families.forEach((family, index) => {
    if (!used.has(index + 1)) discarded.push({ family, reason: 'non-classe' })
  })
  return { groups: read.map(({ group }) => group), discarded }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
