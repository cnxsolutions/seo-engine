'use client'

import { useState } from 'react'
import { Merge } from 'lucide-react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import type { StoredSubject } from '@/lib/keywords/campaign-store'
import { volumeLabel } from '@/lib/keywords/labels'

/** Several subjects, one page: the operator says which keyword names it. It cannot be undone. */
export function MergeDialog({ campaignId, subjects, onClose, onMerged }: {
  campaignId: string
  /** Best score first. */
  subjects: readonly StoredSubject[]
  onClose: () => void
  onMerged: () => void
}) {
  const [target, setTarget] = useState(subjects[0].id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const merge = async () => {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/keywords`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target, sources: subjects.map((subject) => subject.id).filter((id) => id !== target) }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) setError(data.error || `Erreur ${response.status}`)
      else if (!data.merged) setError('Ces sujets ont changé entre-temps : fermez, puis relisez la liste.')
      else return onMerged()
    } catch {
      setError('Impossible de joindre le serveur.')
    }
    setBusy(false)
  }

  return (
    <ConfirmDialog
      open
      title={`Fusionner ces ${subjects.length} sujets ?`}
      confirmLabel="Fusionner"
      confirmIcon={Merge}
      tone="primary"
      busy={busy}
      error={error}
      errorTitle="Fusion refusée"
      onConfirm={merge}
      onClose={onClose}
    >
      <p>Une seule page les traitera tous. Choisissez le mot-clé qu’elle vise ; les autres deviennent ses formulations. Une fusion ne se défait pas.</p>
      <fieldset className="merge-choices" disabled={busy}>
        <legend className="field-label">Mot-clé visé</legend>
        {subjects.map((subject) => (
          <label key={subject.id} className="check-label">
            <input type="radio" name="merge-target" className="choice-box" checked={target === subject.id} onChange={() => setTarget(subject.id)} />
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
