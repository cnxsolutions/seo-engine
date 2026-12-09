// ─────────────────────────────────────────────────────────────────────────────
// La couverture déclarée par le rédacteur (SERP-4 ; docs/cadrage.md § 3.11)
// SEO Engine - Pour chaque question posée : le titre qui y répond, ou le motif
// de l'écart.
// ─────────────────────────────────────────────────────────────────────────────
//
// Au L12a, la couverture est RENDUE et RANGÉE avec la page, rien de plus : le
// contrôle (le titre existe-t-il, la section compte-t-elle 40 mots) arrive au
// L12b, en mode observé. Ce fichier lit la réponse du modèle, question par
// question, sans jamais lui faire confiance sur l'ordre ni sur la forme.

import { contentTokens, jaccardIndex, normalizeForMatch } from '../text/text-utils'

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
