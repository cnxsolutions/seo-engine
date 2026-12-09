// ─────────────────────────────────────────────────────────────────────────────
// La couverture déclarée par le rédacteur (SERP-4 ; docs/cadrage.md § 3.11)
// SEO Engine - Pour chaque question posée : le titre qui y répond, ou le motif
// de l'écart.
// ─────────────────────────────────────────────────────────────────────────────
//
// Deux temps. `readDeclaredCoverage` lit la réponse du modèle, question par
// question, sans lui faire confiance sur l'ordre ni sur la forme (L12a).
// `checkQuestionCoverage` vérifie ce qu'il a déclaré contre la page écrite
// (L12b, SERP-5) : le titre existe-t-il, parle-t-il de la question, la section
// qui le suit dit-elle quelque chose. Domaine pur : la page arrive déjà
// découpée en titres (`lib/pipeline/sections.ts`).

import { contentTokens, jaccardIndex, normalizeForMatch } from '../text/text-utils'
import type { ResearchQuestion, SearchEngine } from './research'

export interface DeclaredCoverage {
  /** La question de la consigne, telle qu'elle a été posée. */
  question: string
  /** Le titre (H2, H3 ou question de FAQ) que le rédacteur dit y répondre. */
  heading: string | null
  /** Pourquoi le rédacteur l'a écartée. */
  skippedBecause: string | null
}

/**
 * Une réponse du modèle reformule parfois la question qu'elle reprend ; au-delà
 * de cette proximité de mots, c'est la même question.
 */
const SAME_QUESTION_SIMILARITY = 0.5

interface RawEntry {
  question: string
  heading: string | null
  skippedBecause: string | null
}

/**
 * Une ligne par question posée, dans l'ordre de la consigne. Une question que
 * le modèle n'a pas reprise reste avec ni titre ni motif : le L12b la comptera
 * manquante. Un titre l'emporte sur un motif donné en même temps.
 */
export function readDeclaredCoverage(asked: readonly string[], raw: unknown): DeclaredCoverage[] {
  const entries = parseEntries(raw)
  const used = new Set<number>()

  return asked.map((question) => {
    const index = findEntry(question, entries, used)
    if (index === -1) return { question, heading: null, skippedBecause: null }

    used.add(index)
    const entry = entries[index]
    return entry.heading
      ? { question, heading: entry.heading, skippedBecause: null }
      : { question, heading: null, skippedBecause: entry.skippedBecause }
  })
}

function parseEntries(raw: unknown): RawEntry[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({
      question: text(item.question),
      heading: text(item.heading) || null,
      skippedBecause: text(item.skippedBecause) || null,
    }))
    .filter((entry) => entry.question && (entry.heading || entry.skippedBecause))
}

function findEntry(question: string, entries: readonly RawEntry[], used: ReadonlySet<number>): number {
  const key = normalizeForMatch(question)
  const exact = entries.findIndex((entry, index) => !used.has(index) && normalizeForMatch(entry.question) === key)
  if (exact !== -1) return exact

  const tokens = new Set(contentTokens(question))
  let best = -1
  let bestScore = SAME_QUESTION_SIMILARITY
  entries.forEach((entry, index) => {
    if (used.has(index)) return
    const score = jaccardIndex(tokens, new Set(contentTokens(entry.question)))
    if (score >= bestScore) {
      best = index
      bestScore = score
    }
  })
  return best
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
}

// ─── Le contrôle (SERP-5, § 3.11) ────────────────────────────────────────────

/**
 * Observer, ou refuser (décision 38). Une constante du code, pas une variable
 * du serveur : la bascule est une décision unique, prise au L12d sur les
 * chiffres d'un cycle complet observé, et tracée dans l'historique.
 */
export type CoverageMode = 'observe' | 'block'

export const COVERAGE_ENFORCEMENT: CoverageMode = 'observe'

/** Les seuils de départ (§ 3.11), que le L12d règle sur les chiffres relevés. */
export const COVERAGE_RULES = {
  /** En dessous, rien de significatif à mesurer : aucune règle. */
  minQuestions: 3,
  minCoveredShare: 2 / 3,
  maxSkippedShare: 1 / 3,
  /** Une section plus courte n'est pas une réponse : un titre et une phrase. */
  minSectionWords: 40,
} as const

/** Un titre de la page (H2 ou H3) et la longueur de ce qu'il ouvre. */
export interface OutlineEntry {
  level: number
  text: string
  /** Mots jusqu'au titre suivant de même niveau ou plus haut, sous-titres compris. */
  words: number
}

/** Une question de la FAQ et la longueur de sa réponse. */
export interface FaqAnswer {
  question: string
  answerWords: number
}

export type MissingCause =
  /** Le rédacteur ne l'a ni traitée ni écartée, et aucun titre de la page ne la reprend. */
  | 'not-declared'
  /** Le titre déclaré n'est pas dans la page. */
  | 'heading-not-found'
  /** Le titre déclaré ne parle pas de la question (aucun mot significatif commun). */
  | 'no-shared-word'
  /** Le titre est là, mais la section qui le suit compte moins de 40 mots. */
  | 'section-too-short'

export type QuestionOutcome =
  /** `declared` : faux quand le rédacteur ne l'a pas dit, mais qu'un titre de la page reprend la question. */
  | { status: 'covered'; heading: string; declared: boolean }
  | { status: 'skipped'; reason: string }
  | { status: 'missing'; cause: MissingCause; heading: string | null }

export type CheckedQuestion = { question: string; engine: SearchEngine } & QuestionOutcome

export interface CoverageCheck {
  /** Assez de questions lues pour que la règle s'applique. */
  applies: boolean
  mode: CoverageMode
  total: number
  covered: number
  skipped: number
  missing: number
  /** Le seuil est tenu, ou la règle ne s'applique pas. */
  meetsThreshold: boolean
  questions: CheckedQuestion[]
}

export interface CoverageInput {
  /** Les questions de la fiche, telles que la consigne les a données. */
  questions: readonly ResearchQuestion[]
  /** `GeneratedPage.questionCoverage`. */
  declared: readonly DeclaredCoverage[]
  /** Les H2 et H3 de la page, dans l'ordre. */
  outline: readonly OutlineEntry[]
  faq: readonly FaqAnswer[]
  /** Villes de la campagne et nom du client : un mot partagé avec eux ne prouve rien. */
  excludedWords: readonly string[]
  /** Les tests et le L12d seulement ; la production lit COVERAGE_ENFORCEMENT. */
  mode?: CoverageMode
}

/**
 * Des mots qui ouvrent une question sans en dire le sujet, absents de la liste
 * des mots vides : « Combien coûte un couvreur ? » et « Combien de temps pour
 * un devis ? » ne partagent rien.
 */
const QUESTION_WORDS: ReadonlySet<string> = new Set(['combien', 'lequel', 'laquelle', 'lesquels', 'lesquelles'])

/**
 * Chaque question de la fiche : traitée, écartée avec un motif, ou manquante.
 *
 * Le rédacteur déclare ; la page tranche. Un titre déclaré compte s'il est dans
 * la page, s'il partage au moins un mot significatif avec la question, et si sa
 * section (ou sa réponse de FAQ) compte au moins 40 mots. Une question que le
 * rédacteur a oublié de déclarer, mais qu'un titre de la page reprend, compte
 * traitée : la consigne demandait d'en faire des titres, et une page qui l'a
 * fait ne doit pas perdre sur un oubli de sa fiche.
 */
export function checkQuestionCoverage(input: CoverageInput): CoverageCheck {
  const excluded = new Set(input.excludedWords.flatMap((word) => normalizeForMatch(word).split(' ')).filter(Boolean))
  const headings = collectHeadings(input.outline, input.faq)

  const questions = input.questions.map((asked): CheckedQuestion => {
    const declared = input.declared.find((entry) => normalizeForMatch(entry.question) === normalizeForMatch(asked.text))
    return { question: asked.text, engine: asked.engine, ...judge(asked.text, declared, headings, excluded) }
  })

  const total = questions.length
  const covered = questions.filter((q) => q.status === 'covered').length
  const skipped = questions.filter((q) => q.status === 'skipped').length
  const applies = total >= COVERAGE_RULES.minQuestions
  const epsilon = 1e-9

  return {
    applies,
    mode: input.mode ?? COVERAGE_ENFORCEMENT,
    total,
    covered,
    skipped,
    missing: total - covered - skipped,
    meetsThreshold:
      !applies ||
      (covered / total >= COVERAGE_RULES.minCoveredShare - epsilon &&
        skipped / total <= COVERAGE_RULES.maxSkippedShare + epsilon),
    questions,
  }
}

/** Le nombre de questions à traiter au moins, et à écarter au plus, sur `total`. */
export function coverageBounds(total: number): { minCovered: number; maxSkipped: number } {
  return {
    minCovered: Math.ceil(total * COVERAGE_RULES.minCoveredShare - 1e-9),
    maxSkipped: Math.floor(total * COVERAGE_RULES.maxSkippedShare + 1e-9),
  }
}

interface PageHeading {
  key: string
  text: string
  words: number
}

/** Les titres de la page et les questions de la FAQ, une entrée par texte, la plus longue section gardée. */
function collectHeadings(outline: readonly OutlineEntry[], faq: readonly FaqAnswer[]): PageHeading[] {
  const byKey = new Map<string, PageHeading>()
  const add = (text: string, words: number): void => {
    const key = normalizeForMatch(text)
    if (!key) return
    const known = byKey.get(key)
    if (!known || words > known.words) byKey.set(key, { key, text: text.trim(), words })
  }
  for (const entry of outline) if (entry.level === 2 || entry.level === 3) add(entry.text, entry.words)
  for (const item of faq) add(item.question, item.answerWords)
  return [...byKey.values()]
}

function judge(
  question: string,
  declared: DeclaredCoverage | undefined,
  headings: readonly PageHeading[],
  excluded: ReadonlySet<string>
): QuestionOutcome {
  const similar = headingsTakingUp(question, headings)
  const answering = similar.find((heading) => !weakness(question, heading, excluded))

  if (declared?.heading) {
    const heading = headings.find((entry) => entry.key === normalizeForMatch(declared.heading ?? ''))
    const cause = heading ? weakness(question, heading, excluded) : 'heading-not-found'
    if (heading && !cause) return { status: 'covered', heading: heading.text, declared: true }
    if (answering) return { status: 'covered', heading: answering.text, declared: false }
    return { status: 'missing', cause: cause ?? 'heading-not-found', heading: declared.heading }
  }

  if (declared?.skippedBecause) return { status: 'skipped', reason: declared.skippedBecause }

  if (answering) return { status: 'covered', heading: answering.text, declared: false }
  // A heading takes the question up but says too little under it: that is the
  // cause worth naming, not the missing declaration.
  const closest = similar[0]
  const cause = closest ? weakness(question, closest, excluded) : null
  return cause && closest
    ? { status: 'missing', cause, heading: closest.text }
    : { status: 'missing', cause: 'not-declared', heading: null }
}

/** Pourquoi ce titre ne couvre pas la question ; null s'il la couvre. */
function weakness(question: string, heading: PageHeading, excluded: ReadonlySet<string>): MissingCause | null {
  const asked = significantWords(question, excluded)
  if (!significantWords(heading.text, excluded).some((word) => asked.includes(word))) return 'no-shared-word'
  if (heading.words < COVERAGE_RULES.minSectionWords) return 'section-too-short'
  return null
}

/**
 * Les titres qui reprennent la question elle-même (même seuil que la lecture de
 * la réponse du rédacteur), le plus proche d'abord.
 */
function headingsTakingUp(question: string, headings: readonly PageHeading[]): PageHeading[] {
  const key = normalizeForMatch(question)
  const tokens = new Set(contentTokens(question))
  return headings
    .map((heading) => ({ heading, score: heading.key === key ? 1 : jaccardIndex(tokens, new Set(contentTokens(heading.text))) }))
    .filter((entry) => entry.score >= SAME_QUESTION_SIMILARITY)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.heading)
}

function significantWords(text: string, excluded: ReadonlySet<string>): string[] {
  return contentTokens(text).filter((word) => !excluded.has(word) && !QUESTION_WORDS.has(word))
}
