// ─────────────────────────────────────────────────────────────────────────────
// Ce que les gens cherchent : ce que la page avait sous les yeux en s'écrivant,
// et ce qu'elle en a fait (SERP-7). Repliée au pied du texte (./PageReader.tsx).
// ─────────────────────────────────────────────────────────────────────────────

import { formatMetric, formatMoment } from '@/components/ui'
import type { ResearchResponse, ResearchSheetView } from '@/lib/serp/research-response'
import {
  ENGINE_NAMES,
  coverageConsequence,
  coverageHeadline,
  coverageVerdict,
  questionOutcome,
} from '@/lib/serp/research-labels'
import type { CoverageCheck } from '@/src/core/domain/serp/coverage'
import type { SearchEngine } from '@/src/core/domain/serp/research'

/** Rien sur une page écrite sans fiche de recherche. */
export function ResearchSheet({ research: { sheet, coverage } }: { research: ResearchResponse }) {
  if (!sheet && !coverage) return null
  return (
    <details className="page-panel__fold">
      <summary>Ce que les gens cherchent{sheet && `, lu dans Google le ${formatMoment(sheet.readAt)}`}</summary>
      <div className="research-sheet">
        {coverage ? <CoverageSection coverage={coverage} /> : sheet && <AskedQuestions sheet={sheet} />}
        {sheet && <SheetSection sheet={sheet} />}
      </div>
    </details>
  )
}

/** Chaque question réellement posée, et ce que la page en a fait. */
function CoverageSection({ coverage }: { coverage: CoverageCheck }) {
  return (
    <section className="research-sheet__section" aria-label="Questions réellement posées">
      <h5 className="page-panel__title">Questions réellement posées</h5>
      <p className="research-sheet__text">
        <strong className="research-sheet__figure">{coverageHeadline(coverage)}</strong>
        {' — '}
        {coverageVerdict(coverage)}
        {coverage.applies && !coverage.meetsThreshold && <> {coverageConsequence(coverage.mode)}</>}
      </p>

      <ul className="research-sheet__questions">
        {coverage.questions.map((question) => {
          const outcome = questionOutcome(question)
          return (
            <li key={question.question} className="research-question">
              <AskedQuestion text={question.question} engine={question.engine} />
              <p className="research-sheet__text">
                <span className={`badge badge-${outcome.tone}`}>{outcome.label}</span> {outcome.detail}
              </p>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Page écrite avant le contrôle des questions : on montre ce qui avait été transmis. */
function AskedQuestions({ sheet }: { sheet: ResearchSheetView }) {
  return (
    <section className="research-sheet__section" aria-label="Questions réellement posées">
      <h5 className="page-panel__title">Questions réellement posées</h5>
      {sheet.questions.length > 0 ? (
        <ul className="research-sheet__questions">
          {sheet.questions.map((question) => (
            <li key={question.text} className="research-question">
              <AskedQuestion text={question.text} engine={question.engine} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="research-sheet__text">Aucune question à traiter n’a été trouvée pour cette recherche.</p>
      )}
    </section>
  )
}

/** En ligne, badge compris : à 375 px la question passe à la ligne sous son moteur, pas après lui. */
function AskedQuestion({ text, engine }: { text: string; engine: SearchEngine }) {
  return (
    <p className="research-question__text">
      <span className="badge badge-muted">{ENGINE_NAMES[engine]}</span> {text}
    </p>
  )
}

function SheetSection({ sheet }: { sheet: ResearchSheetView }) {
  return (
    <section className="research-sheet__section" aria-label="La recherche lue">
      <h5 className="page-panel__title">La recherche lue</h5>
      <p className="research-sheet__text">« {sheet.query} »</p>
      <ul className="research-sheet__engines">
        {sheet.engines.map((engine) => (
          <li key={engine.engine} className="research-sheet__text">
            <strong>{ENGINE_NAMES[engine.engine]}</strong>
            {engine.fetchedAt ? ` : lu le ${formatMoment(engine.fetchedAt)}` : ` : non lu — ${engine.cause}`}
          </li>
        ))}
        {sheet.otherFailures.map((cause) => (
          <li key={cause} className="research-sheet__text">{cause}</li>
        ))}
      </ul>

      <ChipGroup label="Questions écartées, sans rapport avec la page" lines={sheet.setAside.map((question) => question.text)} />
      <ChipGroup label="Recherches associées" lines={sheet.relatedSearches} />
      <ChipGroup label="Ce que les gens tapent" lines={sheet.suggestions} />
      <ChipGroup label="Vocabulaire des pages en tête" lines={sheet.vocabulary} />

      {sheet.medianWordCount !== null && (
        <p className="research-sheet__text">
          Pages concurrentes : {formatMetric(sheet.medianWordCount)} mots en médiane, sur{' '}
          {sheet.competitorCount} page{sheet.competitorCount > 1 ? 's' : ''} lue{sheet.competitorCount > 1 ? 's' : ''}.
        </p>
      )}
    </section>
  )
}

function ChipGroup({ label, lines }: { label: string; lines: string[] }) {
  if (lines.length === 0) return null
  return (
    <div className="research-sheet__group">
      <span className="research-sheet__label">{label}</span>
      <span className="research-sheet__chips">
        {lines.map((line) => <span key={line} className="chip">{line}</span>)}
      </span>
    </div>
  )
}
