'use client'

// What needs no choice any more: answered by a page of the site, online, or set aside.

import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { SubjectsScreen } from '@/lib/home/read-subjects'
import type { StoredSubject, SubjectDecision } from '@/lib/keywords/campaign-store'
import { pageUrl, volumeLabel } from '@/lib/keywords/labels'
import { DiscardedKeywords } from './DiscardedKeywords'
import { PublishedSubjects } from './PublishedSubjects'
import { useShowMore } from './use-show-more'

const COVERED_ROWS = 5
const REFUSED_ROWS = 20

export function CoveredSubjects({ subjects, siteUrl }: { subjects: readonly StoredSubject[]; siteUrl: string | null }) {
  const { shown, more } = useShowMore(subjects, COVERED_ROWS)
  if (subjects.length === 0) return null
  return (
    <section className="subjects__section" aria-labelledby="covered">
      <h3 id="covered" className="subjects__title">Votre site y répond déjà</h3>
      <ul className="panel subject-rows">
        {shown.map(({ id, main_keyword: name, covered_by: path, coverage_evidence: [evidence] }) => {
          const href = path && pageUrl(siteUrl, path)
          return (
            <li key={id} className="subject-row">
              <div className="subject-row__main">
                <h4 className="subject__name">{name}</h4>
                <p className="subject-row__text">{evidence ?? 'Une page du site traite déjà cette recherche.'}</p>
              </div>
              {href && (
                <a href={href} target="_blank" rel="noreferrer" className="btn-secondary subject-choice" aria-label={`Voir la page qui répond à « ${name} »`}>
                  Voir la page <ArrowUpRight size={14} aria-hidden="true" />
                </a>
              )}
            </li>
          )
        })}
      </ul>
      {more}
    </section>
  )
}

/** The measures are read when the list is opened, never with the screen. */
export function PublishedPages({ campaignId, siteId, subjects }: { campaignId: string; siteId: string; subjects: readonly StoredSubject[] }) {
  const [open, setOpen] = useState(false)
  if (subjects.length === 0) return null
  return (
    <section className="subjects__section" aria-labelledby="online">
      <h3 id="online" className="subjects__title">Pages en ligne</h3>
      <details className="panel subject-fold" onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>Voir ce que Google en montre <span className="tabs__count">{subjects.length}</span></summary>
        {open && <PublishedSubjects campaignId={campaignId} siteId={siteId} subjects={subjects} />}
      </details>
    </section>
  )
}

export function RefusedSearches({ campaignId, subjects, discarded, locked, onDecide }: {
  campaignId: string
  /** Refused by the operator. */
  subjects: readonly StoredSubject[]
  discarded: SubjectsScreen['discarded']
  locked: boolean
  onDecide: (ids: readonly string[], decision: SubjectDecision) => void
}) {
  if (subjects.length === 0 && !discarded) return null
  return (
    <section id="ecartees" className="subjects__section" aria-labelledby="refused">
      <h3 id="refused" className="subjects__title">Recherches écartées</h3>
      <div className="panel subject-folds">
        {subjects.length > 0 && (
          <details className="subject-fold">
            <summary>Refusées par vous <span className="tabs__count">{subjects.length}</span></summary>
            <RefusedByHand subjects={subjects} locked={locked} onDecide={onDecide} />
          </details>
        )}
        {discarded && <DiscardedKeywords key={discarded.research} campaignId={campaignId} counts={discarded.counts} />}
      </div>
    </section>
  )
}

function RefusedByHand({ subjects, locked, onDecide }: Pick<Parameters<typeof RefusedSearches>[0], 'subjects' | 'locked' | 'onDecide'>) {
  const { shown, more } = useShowMore(subjects, REFUSED_ROWS)
  return (
    <>
      <ul className="subject-refused">
        {shown.map((subject) => (
          <li key={subject.id}>
            <span><strong>{subject.main_keyword}</strong> : {volumeLabel(subject)}</span>
            <button
              type="button"
              className="btn-link subject-link"
              disabled={locked}
              onClick={() => onDecide([subject.id], 'validated')}
              aria-label={`Écrire la page pour « ${subject.main_keyword} »`}
            >
              Écrire la page
            </button>
          </li>
        ))}
      </ul>
      {more}
    </>
  )
}
