'use client'

// ─────────────────────────────────────────────────────────────────────────────
// Ce que les gens cherchent — la fiche de recherche d'une page et sa couverture
// (SERP-7)
// ─────────────────────────────────────────────────────────────────────────────
//
// Deux pièces, rendues par toutes les lignes de l'onglet Publication, comme la
// preuve d'un quasi-doublon (./queue-bits.tsx) :
// - `CoverageBadge`, dans la ligne : « 5 questions sur 6 traitées », lu dans le
//   flux sans rien charger de plus ;
// - `ResearchDisclosure`, sous la ligne : la fiche entière, demandée au serveur
//   la première fois qu'on la déplie, jamais avant. Soixante fiches chargées
//   d'office pour une ou deux ouvertes alourdiraient chaque rafraîchissement.
//
// Un fichier à part, et non queue-bits.tsx : celui-ci porte un état et un fetch,
// donc 'use client', que queue-bits n'a délibérément pas.

import { useState } from 'react'
import { ChevronRight, Loader2 } from 'lucide-react'
import { Notice, formatMetric, formatMoment } from '@/components/ui'
import type { FeedResearch } from '@/app/api/generate/feed-types'
import type { ResearchResponse, ResearchSheetView } from '@/app/api/generations/[id]/research/types'
import type { CoverageCheck } from '@/src/core/domain/serp/coverage'
import type { SearchEngine } from '@/src/core/domain/serp/research'
import {
  ENGINE_NAMES,
  coverageConsequence,
  coverageHeadline,
  coverageTone,
  coverageVerdict,
  questionOutcome,
} from '@/lib/serp/research-labels'
import './publication.css'

/** Le chiffre de la ligne. Rien tant que la page n'a pas de contrôle des questions. */
export function CoverageBadge({ research }: { research: FeedResearch | null }) {
  const coverage = research?.coverage
  if (!coverage) return null

  return (
    <span className={`badge badge-${coverageTone(coverage)}`} title={coverageVerdict(coverage)}>
      {coverageHeadline(coverage)}
    </span>
  )
}

/** La fiche, repliée. Rien sur une page écrite sans fiche de recherche. */
export function ResearchDisclosure({ generationId, research }: { generationId: string; research: FeedResearch | null }) {
  if (!research) return null
  return <ResearchDetails generationId={generationId} readAt={research.readAt} />
}

type Load =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; data: ResearchResponse }

const READ_FAILED = 'Lecture de la fiche impossible pour le moment.'

function ResearchDetails({ generationId, readAt }: { generationId: string; readAt: string }) {
  const [load, setLoad] = useState<Load>({ state: 'idle' })

  const read = async (): Promise<void> => {
    setLoad({ state: 'loading' })
    try {
      const res = await fetch(`/api/generations/${generationId}/research`, { cache: 'no-store' })
      const body = (await res.json().catch(() => null)) as (ResearchResponse & { error?: string }) | null
      if (!res.ok || !body) {
        setLoad({ state: 'error', message: body?.error ?? READ_FAILED })
        return
      }
      setLoad({ state: 'ready', data: body })
    } catch {
      setLoad({ state: 'error', message: 'Le serveur ne répond pas : la fiche n’a pas pu être lue.' })
    }
  }

  return (
    <details
      className="inset research-sheet"
      onToggle={(event) => {
        if (event.currentTarget.open && load.state === 'idle') void read()
      }}
    >
      {/* Flex retire le triangle natif du <summary> : le chevron le remplace. */}
      <summary className="research-sheet__summary">
        <ChevronRight size={14} className="research-sheet__chevron" aria-hidden="true" />
        <span className="research-sheet__title">Ce que les gens cherchent</span>
        <span className="research-sheet__text">recherche lue le {formatMoment(readAt)}</span>
      </summary>

      <div className="research-sheet__body">
        {load.state === 'loading' && (
          <p className="research-sheet__text research-sheet__loading" role="status">
            <Loader2 size={14} className="spin" aria-hidden="true" /> Lecture de la fiche…
          </p>
        )}
        {load.state === 'error' && (
          <Notice tone="serious" inline title={load.message} action={{ label: 'Réessayer', onClick: () => { void read() } }} />
        )}
        {load.state === 'ready' && <SheetContent data={load.data} />}
      </div>
    </details>
  )
}

function SheetContent({ data }: { data: ResearchResponse }) {
  const { sheet, coverage } = data
  if (!sheet && !coverage) {
    return <p className="research-sheet__text">La fiche de cette page n’a pas pu être relue.</p>
  }

  return (
    <>
      {coverage ? (
        <CoverageSection coverage={coverage} />
      ) : (
        sheet && <AskedQuestions sheet={sheet} />
      )}
      {sheet && <SheetSection sheet={sheet} />}
    </>
  )
}

/** Chaque question réellement posée, et ce que la page en a fait. */
function CoverageSection({ coverage }: { coverage: CoverageCheck }) {
  return (
    <section className="research-sheet__section" aria-label="Questions réellement posées">
      <h3 className="eyebrow research-sheet__heading">Questions réellement posées</h3>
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
      <h3 className="eyebrow research-sheet__heading">Questions réellement posées</h3>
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
      <h3 className="eyebrow research-sheet__heading">La recherche lue</h3>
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
