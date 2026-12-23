// ─────────────────────────────────────────────────────────────────────────────
// La fiche et la couverture, relues depuis la base (SERP-7)
// SEO Engine - Ce que `generations.page_payload` garde de la recherche d'une
// page, relu sans lui faire confiance.
// ─────────────────────────────────────────────────────────────────────────────
//
// Le jsonb arrive sans type, et il a pu être écrit par une version plus
// ancienne du moteur (une fiche du L12a n'a pas de verdict de couverture) ou à
// la main. Ces deux fonctions sont la seule porte du domaine pour lui : elles ne
// lèvent jamais, rendent null quand l'essentiel manque, et laissent tomber ce
// qu'elles ne reconnaissent pas plutôt que de le transmettre à l'écran.

import type { CheckedQuestion, CoverageCheck, CoverageMode, MissingCause } from './coverage'
import {
  SET_ASIDE_REASONS,
  type CompetitorReading,
  type EngineReading,
  type ResearchFailure,
  type ResearchQuestion,
  type SearchEngine,
  type SearchResearch,
  type SetAsideQuestion,
} from './research'

type Raw = Record<string, unknown>

const MISSING_CAUSES: readonly MissingCause[] = ['not-declared', 'heading-not-found', 'no-shared-word', 'section-too-short']
const FAILURE_SOURCES: ReadonlyArray<ResearchFailure['source']> = ['google', 'bing', 'suggestions', 'concurrents']

export function parseStoredResearch(raw: unknown): SearchResearch | null {
  const value = record(raw)
  const query = text(value?.query)
  const readAt = text(value?.readAt)
  if (!value || !query || !readAt) return null

  return {
    query,
    readAt,
    google: engineReading(value.google, 'google'),
    bing: engineReading(value.bing, 'bing'),
    competitors: list(value.competitors, competitor),
    medianWordCount: count(value.medianWordCount),
    questions: list(value.questions, question),
    ...(Array.isArray(value.setAside) ? { setAside: list(value.setAside, setAsideQuestion) } : {}),
    relatedSearches: texts(value.relatedSearches),
    suggestions: texts(value.suggestions),
    vocabulary: texts(value.vocabulary),
    // Absentes d'une fiche lue avant M2c : relue telle quelle, sans liste vide inventée.
    ...(Array.isArray(value.commonSections) ? { commonSections: texts(value.commonSections) } : {}),
    failures: list(value.failures, failure),
  }
}

export function parseStoredCoverage(raw: unknown): CoverageCheck | null {
  const value = record(raw)
  if (!value || !Array.isArray(value.questions)) return null

  const questions = list(value.questions, checkedQuestion)
  const covered = questions.filter((entry) => entry.status === 'covered').length
  const skipped = questions.filter((entry) => entry.status === 'skipped').length
  const mode: CoverageMode = value.mode === 'block' ? 'block' : 'observe'

  return {
    // Les décisions de la règle telle qu'elle était le jour du contrôle ; les
    // comptes, eux, se refont sur les questions effectivement relues.
    applies: value.applies === true,
    mode,
    total: questions.length,
    covered,
    skipped,
    missing: questions.length - covered - skipped,
    meetsThreshold: value.meetsThreshold !== false,
    questions,
  }
}

// ─── Les morceaux ────────────────────────────────────────────────────────────

function engineReading(raw: unknown, engine: SearchEngine): EngineReading | null {
  const value = record(raw)
  if (!value) return null
  return {
    engine,
    fetchedAt: text(value.fetchedAt) ?? '',
    questions: texts(value.questions),
    relatedSearches: texts(value.relatedSearches),
    topResults: list(value.topResults, (entry) => {
      const url = text(entry.url)
      const position = count(entry.position)
      return url && position !== null ? { position, title: text(entry.title) ?? '', url } : null
    }),
  }
}

function competitor(entry: Raw): CompetitorReading | null {
  const url = text(entry.url)
  const position = count(entry.position)
  const words = count(entry.words)
  return url && position !== null && words !== null ? { url, position, words } : null
}

function question(entry: Raw): ResearchQuestion | null {
  const value = text(entry.text)
  const engine = searchEngine(entry.engine)
  return value && engine ? { text: value, engine } : null
}

function setAsideQuestion(entry: Raw): SetAsideQuestion | null {
  const asked = question(entry)
  const reason = SET_ASIDE_REASONS.find((known) => known === entry.reason)
  return asked && reason ? { ...asked, reason } : null
}

function failure(entry: Raw): ResearchFailure | null {
  const source = FAILURE_SOURCES.find((known) => known === entry.source)
  const cause = text(entry.cause)
  return source && cause ? { source, cause } : null
}

function checkedQuestion(entry: Raw): CheckedQuestion | null {
  const asked = text(entry.question)
  const engine = searchEngine(entry.engine)
  if (!asked || !engine) return null

  const base = { question: asked, engine }
  switch (entry.status) {
    case 'covered': {
      const heading = text(entry.heading)
      return heading ? { ...base, status: 'covered', heading, declared: entry.declared !== false } : null
    }
    case 'skipped': {
      const reason = text(entry.reason)
      return reason ? { ...base, status: 'skipped', reason } : null
    }
    case 'missing': {
      const cause = MISSING_CAUSES.find((known) => known === entry.cause) ?? 'not-declared'
      return { ...base, status: 'missing', cause, heading: text(entry.heading) }
    }
    default:
      return null
  }
}

// ─── Lecture prudente ────────────────────────────────────────────────────────

function record(raw: unknown): Raw | null {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Raw) : null
}

function text(raw: unknown): string | null {
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null
}

function texts(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.map(text).filter((value): value is string => value !== null) : []
}

function count(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : null
}

function searchEngine(raw: unknown): SearchEngine | null {
  return raw === 'google' || raw === 'bing' ? raw : null
}

function list<T>(raw: unknown, read: (entry: Raw) => T | null): T[] {
  if (!Array.isArray(raw)) return []
  return raw.map(record).flatMap((entry) => {
    const value = entry ? read(entry) : null
    return value ? [value] : []
  })
}
