'use client'

// ─────────────────────────────────────────────────────────────────────────────
// Les sujets, du plus intéressant au moins (MOT-7, MOT-8)
//
// Chaque ligne dit ce qui se décide : le mot-clé principal, combien il est
// recherché et d'après qui, à quoi pense celui qui le tape. Le détail — les
// autres formulations, ce qui a pesé sur la note — se déplie.
// ─────────────────────────────────────────────────────────────────────────────

import { ArrowUpRight } from 'lucide-react'
import { Button } from '@/components/ui'
import type { StoredKeyword, StoredSubject, SubjectDecision } from '@/lib/keywords/campaign-store'
import { ORIGIN_LABELS, isDecidable, pageUrl, subjectFacts, volumeLabel } from '@/lib/keywords/labels'

interface SubjectListProps {
  subjects: readonly StoredSubject[]
  /** Every subject of the campaign: a parent may sit in another view. */
  all: readonly StoredSubject[]
  keywordsOf: ReadonlyMap<string, StoredKeyword[]>
  selected: ReadonlySet<string>
  siteUrl: string | null
  /** The subjects are being rebuilt: nothing can be decided for a minute. */
  locked: boolean
  onSelect: (ids: ReadonlySet<string>) => void
  onDecide: (ids: readonly string[], decision: SubjectDecision) => void
}

export function SubjectList({ subjects, all, keywordsOf, selected, siteUrl, locked, onSelect, onDecide }: SubjectListProps) {
  const nameOf = new Map(all.map((subject) => [subject.id, subject.main_keyword]))
  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected)
    if (on) next.add(id)
    else next.delete(id)
    onSelect(next)
  }

  return (
    <ul className="subject-list">
      {subjects.map((subject) => (
        <SubjectRow
          key={subject.id}
          subject={subject}
          parent={subject.parent_id ? nameOf.get(subject.parent_id) ?? null : null}
          variants={(keywordsOf.get(subject.id) ?? []).filter((keyword) => keyword.keyword !== subject.main_keyword)}
          selected={selected.has(subject.id)}
          siteUrl={siteUrl}
          locked={locked}
          onToggle={(on) => toggle(subject.id, on)}
          onDecide={(decision) => onDecide([subject.id], decision)}
        />
      ))}
    </ul>
  )
}

const STATUS_NOTES: Partial<Record<StoredSubject['status'], string>> = {
  planned: 'Au plan',
  published: 'Page publiée',
}

function SubjectRow({ subject, parent, variants, selected, siteUrl, locked, onToggle, onDecide }: {
  subject: StoredSubject
  parent: string | null
  variants: readonly StoredKeyword[]
  selected: boolean
  siteUrl: string | null
  locked: boolean
  onToggle: (on: boolean) => void
  onDecide: (decision: SubjectDecision) => void
}) {
  const { main_keyword: name, status } = subject
  const reasons = subject.score_parts.reasons ?? []
  const note = STATUS_NOTES[status]
  const coveringPage = subject.covered_by && pageUrl(siteUrl, subject.covered_by)
  return (
    <li className="subject">
      <div className="subject__pick">
        {isDecidable(subject) && (
          <input type="checkbox" className="choice-box" checked={selected} disabled={locked} onChange={(event) => onToggle(event.target.checked)} aria-label={`Sélectionner « ${name} »`} />
        )}
      </div>
      <div className="subject__body">
        <h3 className="subject__name">
          {name}
          {note && <span className="badge badge-info">{note}</span>}
        </h3>
        <p className="meta">{subjectFacts(subject)}</p>
        {parent && <p className="meta">Dépend de « {parent} »</p>}
        {subject.covered_by && (
          <p className="meta">
            {subject.coverage_evidence[0] ?? 'Déjà traité par une page du site.'}{' '}
            {coveringPage && (
              <a href={coveringPage} target="_blank" rel="noreferrer" className="btn-link">
                Voir la page <ArrowUpRight size={12} aria-hidden="true" />
              </a>
            )}
          </p>
        )}
        {(variants.length > 0 || reasons.length > 0) && (
          <details className="subject__details">
            <summary>
              {variants.length > 0 ? `${variants.length} autre${variants.length > 1 ? 's' : ''} formulation${variants.length > 1 ? 's' : ''}` : 'Détail de la note'}
            </summary>
            {reasons.length > 0 && (
              <ul className="meta subject__reasons">{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
            )}
            {variants.length > 0 && (
              <ul className="meta subject__variants">
                {variants.map((keyword) => (
                  <li key={keyword.keyword}>
                    <strong>{keyword.keyword}</strong> — {volumeLabel(keyword)}, {ORIGIN_LABELS[keyword.origin]}
                  </li>
                ))}
              </ul>
            )}
          </details>
        )}
      </div>
      <div className="subject__score" title="Recherches, intention, valeur du clic et chances d’apparaître">
        <span className="num subject__score-value">{subject.score}</span>
        <span className="meta">note</span>
      </div>
      <div className="subject__actions">
        {status === 'proposed' && (
          <>
            <Button variant="ghost" size="sm" disabled={locked} onClick={() => onDecide('discarded')} ariaLabel={`Écarter « ${name} »`}>Écarter</Button>
            <Button variant="secondary" size="sm" disabled={locked} onClick={() => onDecide('validated')} ariaLabel={`Valider « ${name} »`}>Valider</Button>
          </>
        )}
        {(status === 'validated' || status === 'discarded') && (
          <Button variant="ghost" size="sm" disabled={locked} onClick={() => onDecide('proposed')} ariaLabel={`Remettre « ${name} » à décider`}>Remettre à décider</Button>
        )}
      </div>
    </li>
  )
}
