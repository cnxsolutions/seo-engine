'use client'

// ─────────────────────────────────────────────────────────────────────────────
// « Faut-il une page pour cette recherche ? »
//
// Une ligne par recherche, les plus prometteuses en premier : ce que veulent
// ceux qui la font, combien ils sont, et deux boutons. Recliquer défait le
// choix. Une ligne garde sa place tant qu'on reste sur l'écran.
// ─────────────────────────────────────────────────────────────────────────────

import { useState } from 'react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { closestFirst } from '@/lib/home/choices'
import { counted, type HomeCampaign } from '@/lib/home/state'
import type { StoredKeyword, StoredSubject, SubjectDecision } from '@/lib/keywords/campaign-store'
import { isDecidable, noteLabel, ORIGIN_LABELS, volumeFigure, volumeLabel, whyLabel } from '@/lib/keywords/labels'
import { MergeDialog } from './MergeDialog'
import { useShowMore } from './use-show-more'

const ROWS = 20

type Decide = (ids: readonly string[], decision: SubjectDecision) => void

export function SubjectChoices({ campaign, subjects, nameOf, variantsOf, researched, locked, onDecide, onMerged }: {
  campaign: HomeCampaign
  /** Best first. */
  subjects: readonly StoredSubject[]
  /** Every subject of the campaign, by id. */
  nameOf: ReadonlyMap<string, string>
  variantsOf: ReadonlyMap<string, readonly StoredKeyword[]>
  /** A research was already turned into this list. */
  researched: boolean
  /** Nothing can be decided for a minute. */
  locked: boolean
  onDecide: Decide
  onMerged: () => void
}) {
  const [grouping, setGrouping] = useState<StoredSubject | null>(null)
  const [refusing, setRefusing] = useState(false)
  const { shown, more } = useShowMore(subjects, ROWS)
  const undecided = subjects.filter(({ status }) => status === 'proposed')

  if (subjects.length === 0 && !researched) return null
  return (
    <section className="subjects__section" aria-labelledby="choices">
      <div className="subjects__head">
        <h3 id="choices" className="subjects__title">Faut-il une page pour cette recherche ?</h3>
        {subjects.length > 1 && <p className="subjects__aside">Les plus prometteuses en premier</p>}
      </div>
      {subjects.length === 0 ? (
        <p className="panel subjects__empty">
          Aucune recherche n’attend votre choix.{campaign.active && ' L’outil refait la recherche chaque mois : les nouvelles s’afficheront ici.'}
        </p>
      ) : (
        <>
          <p className="subjects__text">Aucune page de votre site ne répond encore à ces recherches.</p>
          <ul className="panel subject-rows">
            {shown.map((subject) => (
              <ChoiceRow
                key={subject.id}
                subject={subject}
                parent={subject.parent_id ? nameOf.get(subject.parent_id) ?? null : null}
                variants={(variantsOf.get(subject.id) ?? []).filter(({ keyword }) => keyword !== subject.main_keyword)}
                groupable={subjects.length > 1 && isDecidable(subject)}
                locked={locked}
                onDecide={onDecide}
                onGroup={() => setGrouping(subject)}
              />
            ))}
          </ul>
          <div className="subjects__foot">
            {more}
            {undecided.length > 1 && (
              <button type="button" className="btn-link subject-link" disabled={locked} onClick={() => setRefusing(true)}>
                {undecided.length < subjects.length ? `Dire non aux ${undecided.length} autres` : `Dire non aux ${undecided.length} recherches`}
              </button>
            )}
          </div>
        </>
      )}

      {grouping && (
        <MergeDialog
          campaignId={campaign.id}
          target={grouping}
          others={closestFirst(grouping, subjects.filter(({ status }) => status !== 'discarded'))}
          onClose={() => setGrouping(null)}
          onMerged={() => {
            setGrouping(null)
            onMerged()
          }}
        />
      )}
      <ConfirmDialog
        open={refusing}
        title={`Dire non à ${counted(undecided.length, 'recherche')} ?`}
        confirmLabel="Dire non"
        tone="primary"
        busy={false}
        error={null}
        onConfirm={() => {
          onDecide(undecided.map(({ id }) => id), 'discarded')
          setRefusing(false)
        }}
        onClose={() => setRefusing(false)}
      >
        <p>Aucune page ne sera écrite pour elles. Vous les retrouverez dans « Recherches écartées », et vous pourrez changer d’avis.</p>
      </ConfirmDialog>
    </section>
  )
}

function ChoiceRow({ subject, parent, variants, groupable, locked, onDecide, onGroup }: {
  subject: StoredSubject
  /** The broader search this one belongs to. */
  parent: string | null
  variants: readonly StoredKeyword[]
  groupable: boolean
  locked: boolean
  onDecide: Decide
  onGroup: () => void
}) {
  const { id, main_keyword: name, status } = subject
  const { value, unit } = volumeFigure(subject)
  const toggle = (decision: SubjectDecision) => () => onDecide([id], status === decision ? 'proposed' : decision)
  return (
    <li className={`subject-row${status === 'discarded' ? ' subject-row--refused' : ''}`}>
      <div className="subject-row__main">
        <h4 className="subject__name">{name}</h4>
        <p className="subject-row__text">{whyLabel(subject)}</p>
        <details className="subject__details">
          <summary>{variants.length > 1 ? `Aussi tapée de ${variants.length} autres façons` : variants.length === 1 ? 'Aussi tapée d’une autre façon' : 'En savoir plus'}</summary>
          <p className="subject-row__text">{noteLabel(subject)}.{parent && ` Précise la recherche « ${parent} ».`}</p>
          {variants.length > 0 && (
            <ul className="subject__variants">
              {variants.map((variant) => (
                <li key={variant.keyword}><strong>{variant.keyword}</strong> : {volumeLabel(variant)}, {ORIGIN_LABELS[variant.origin]}</li>
              ))}
            </ul>
          )}
          {groupable && <button type="button" className="btn-link subject-link" disabled={locked} onClick={onGroup}>Regrouper avec une autre recherche</button>}
        </details>
      </div>
      <p className="subject-figure">
        <span className="subject-figure__value">{value}</span>
        <span className="subject-figure__unit">{unit}</span>
      </p>
      <div className="subject-row__actions" role="group" aria-label={`Votre choix pour « ${name} »`}>
        <button type="button" className={`${status === 'validated' ? 'btn-primary' : 'btn-secondary'} subject-choice`} aria-pressed={status === 'validated'} disabled={locked} onClick={toggle('validated')}>
          Écrire la page
        </button>
        <button type="button" className={`btn-secondary subject-choice${status === 'discarded' ? ' subject-choice--no' : ''}`} aria-pressed={status === 'discarded'} disabled={locked} onClick={toggle('discarded')}>
          Non
        </button>
      </div>
    </li>
  )
}
