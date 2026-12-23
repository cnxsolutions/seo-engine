// ─────────────────────────────────────────────────────────────────────────────
// Le tri des questions posées, avant la rédaction (M5, PLAN-3 et R7)
// SEO Engine - docs/cadrage-mots-cles.md § 3 et § 4
// ─────────────────────────────────────────────────────────────────────────────
//
// Google répond large. Pour « logiciel gestion madrasa », il a demandé quel
// logiciel choisir pour une église et pour une mairie ; pour un artisan du BTP,
// comment devenir ouvrier. Ces questions arrivaient au rédacteur, qui les
// écartait à raison, et la page passait alors pour incomplète : le contrôle de
// couverture n'admet qu'un nombre d'écarts (constat L12d du 10/12).
//
// Aucune règle de mots ne sépare « église » de « madrasa ». Un appel court au
// modèle juge donc chaque question contre la page et la fiche offre. Il reçoit
// des questions numérotées et rend des numéros : il ne peut ni en inventer, ni
// en reformuler. Dans le doute, ou s'il ne répond pas, la question reste ; et
// une question qui reprend la recherche elle-même reste, quoi qu'il en dise :
// rejoué sur les questions de décembre, il écartait « Comment apparaître sur
// Google Maps ? » de la page « apparaître sur google maps ».

import { parseAiJsonObject } from '@/lib/ai/openai'
import { DEFAULT_PLANNING_MODEL, generateJson } from '@/lib/ai/provider'
import { queryTokens } from '@/lib/google/query-match'
import type { OfferProfileFields } from '@/src/core/domain/offer/profile'
import { SET_ASIDE_REASONS, type ResearchQuestion, type SetAsideQuestion } from '@/src/core/domain/serp/research'

/** Au-delà, la page s'écrit avec toutes les questions : le créneau a son propre délai. */
export const QUESTION_FILTER_TIMEOUT_MS = 30_000

export interface QuestionContext {
  /** La recherche à laquelle la page répond, dans sa ville. */
  query: string
  /** Les lieux de la campagne : une question n'a pas à nommer la ville pour reprendre la recherche. */
  places: readonly string[]
  businessName: string
  businessType: string
  /** La fiche offre validée ; null, la page seule juge. */
  offer: Pick<OfferProfileFields, 'services' | 'exclusions'> | null
}

export interface SortedQuestions {
  kept: ResearchQuestion[]
  setAside: SetAsideQuestion[]
}

type Ask = (prompt: { systemPrompt: string; userPrompt: string }) => Promise<string>

const askModel: Ask = (prompt) =>
  generateJson({ ...prompt, model: DEFAULT_PLANNING_MODEL, maxTokens: 1_500, temperature: 0, standIn: true })

/** Ne lève jamais : sans réponse du modèle, toutes les questions restent. */
export async function sortQuestions(
  questions: readonly ResearchQuestion[],
  context: QuestionContext,
  ask: Ask = askModel
): Promise<SortedQuestions> {
  if (questions.length === 0) return { kept: [], setAside: [] }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('délai dépassé')), QUESTION_FILTER_TIMEOUT_MS)
    })
    const answer = await Promise.race([ask(buildQuestionPrompt(questions, context)), late])
    return readSortedQuestions(parseAiJsonObject(answer, 'tri des questions'), questions, context)
  } catch (error) {
    console.warn(`[research] questions non triées, toutes gardées : ${error instanceof Error ? error.message : error}`)
    return { kept: [...questions], setAside: [] }
  } finally {
    clearTimeout(timer)
  }
}

export function buildQuestionPrompt(
  questions: readonly ResearchQuestion[],
  { query, businessName, businessType, offer }: QuestionContext
): { systemPrompt: string; userPrompt: string } {
  const lines = (items: readonly string[]) => (items.length > 0 ? items.map((item) => `- ${item}`).join('\n') : '- (rien de precise)')
  const sheet = offer
    ? `
## Ce qu'elle vend
${lines(offer.services.map((service) => [service.name, service.audience && `pour ${service.audience}`].filter(Boolean).join(' — ')))}

## Ce qu'elle ne fait pas
${lines(offer.exclusions)}
`
    : ''

  return {
    systemPrompt:
      "Tu prepares une page web pour une entreprise francaise. Tu tries des questions vues sur Google, sans rien inventer. Tu reponds uniquement en JSON valide.",
    userPrompt: `Entreprise : ${businessName} (${businessType}).
La page repond a cette recherche : « ${query} ».
${sheet}
## Questions que Google affiche autour de cette recherche
${questions.map((question, index) => `${index + 1}. ${question.text}`).join('\n')}

## Ce que tu fais
Pour chaque question : le lecteur qui a tape « ${query} » s'attend-il a en trouver la reponse sur cette page ?
Ecarte seulement ce qui ne le concerne pas :
- "hors-sujet" : un autre public, un autre secteur, un autre produit que celui de la recherche ;
- "hors-offre" : un autre besoin que celui du client de cette entreprise (emploi, salaire, formation, ce qu'elle ne fait pas) ;
- "marque" : la question porte sur une autre entreprise ou le produit d'une autre, ou demande de nommer ou de classer des
  entreprises (« la meilleure agence », « la plus connue »).
Reste toujours : une question sur le besoin lui-meme (prix, delai, aides, obligations, facon de choisir), y compris
« comment faire » quand c'est le sujet de la page, et « quel est le meilleur … » pour le type de produit de la page : on y
repond par des criteres. Dans le doute, la question reste.

Reponds en JSON, avec les numeros des seules questions ecartees :
{"hors-sujet":[],"hors-offre":[],"marque":[]}`,
  }
}

/** La réponse, tenue à la liste numérotée : un numéro inconnu est ignoré, l'ordre ne change pas. */
export function readSortedQuestions(
  answer: unknown,
  questions: readonly ResearchQuestion[],
  { query, places }: Pick<QuestionContext, 'query' | 'places'>
): SortedQuestions {
  const root = typeof answer === 'object' && answer !== null ? (answer as Record<string, unknown>) : {}
  const reasonOf = new Map<number, SetAsideQuestion['reason']>()
  for (const reason of SET_ASIDE_REASONS) {
    const numbers = root[reason]
    for (const value of Array.isArray(numbers) ? numbers : []) {
      const index = Number(value) - 1
      if (questions[index] && !reasonOf.has(index)) reasonOf.set(index, reason)
    }
  }
  const placeWords = new Set(places.flatMap(queryTokens))
  const subject = queryTokens(query).filter((word) => !placeWords.has(word))
  const isTheSearch = (question: ResearchQuestion) => {
    const words = new Set(queryTokens(question.text))
    return subject.length > 0 && subject.every((word) => words.has(word))
  }

  const sorted: SortedQuestions = { kept: [], setAside: [] }
  questions.forEach((question, index) => {
    const reason = isTheSearch(question) ? undefined : reasonOf.get(index)
    if (reason) sorted.setAside.push({ ...question, reason })
    else sorted.kept.push(question)
  })
  return sorted
}
