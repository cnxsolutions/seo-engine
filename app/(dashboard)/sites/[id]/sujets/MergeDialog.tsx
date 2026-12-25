'use client'

import { useState } from 'react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import type { StoredSubject } from '@/lib/keywords/campaign-store'
import { MAX_MERGED_SUBJECTS, volumeLabel } from '@/lib/keywords/labels'
import { ask, reasonOf } from '../ask'

/** One page for several searches: the row it was opened from names the page. It cannot be undone. */
export function MergeDialog({ campaignId, target, others, onClose, onMerged }: {
  campaignId: string
  target: StoredSubject
  /** The closest first. */
  others: readonly StoredSubject[]
  onClose: () => void
  onMerged: () => void
}) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen)
    if (on) next.add(id)
    else next.delete(id)
    setChosen(next)
  }

  const merge = async () => {
    if (chosen.size === 0) return setError('Cochez au moins une recherche.')
    if (chosen.size >= MAX_MERGED_SUBJECTS) return setError(`Une page répond à ${MAX_MERGED_SUBJECTS} recherches au plus : décochez-en.`)
    setBusy(true)
    setError(null)
    try {
      const { merged } = await ask<{ merged: number }>(`/api/campaigns/${campaignId}/keywords`, 'PATCH', { target: target.id, sources: [...chosen] })
      if (merged > 0) return onMerged()
      setError('Ces recherches ont changé entre-temps : fermez, puis rechargez la page.')
    } catch (reason) {
      setError(reasonOf(reason))
    }
    setBusy(false)
  }

  return (
    <ConfirmDialog
      open
      title="Une seule page pour plusieurs recherches"
      confirmLabel="Regrouper"
      tone="primary"
      busy={busy}
      error={error}
      errorTitle="Recherches non regroupées"
      onConfirm={merge}
      onClose={onClose}
    >
      <p>La page visera « {target.main_keyword} », et répondra aussi aux recherches cochées. Un regroupement ne se défait pas.</p>
      <fieldset className="merge-choices" disabled={busy}>
        <legend className="field-label">À regrouper avec elle, les plus proches en premier</legend>
        {others.map((subject) => (
          <label key={subject.id} className="check-label">
            <input type="checkbox" className="choice-box" checked={chosen.has(subject.id)} onChange={(event) => toggle(subject.id, event.target.checked)} />
            <span>
              {subject.main_keyword}
              <span className="meta check-label__aside">{volumeLabel(subject)}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </ConfirmDialog>
  )
}
