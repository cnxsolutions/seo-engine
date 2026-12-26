'use client'

import { Send } from 'lucide-react'
import { useId, useState } from 'react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button, FieldError } from '@/components/ui'
import { useScreenRefresh } from '@/components/use-screen-refresh'
import { MAX_POST_LENGTH } from '@/src/core/domain/gbp/posting'
import { ask, reasonOf } from '../ask'

type Gesture = 'send' | 'keep' | 'drop'

/** The post as it will show: its text can still be changed, and what leaves is what is on the screen. */
export function PostEditor({ address, text, link, linkLabel, business }: { address: string; text: string; link: string; linkLabel: string; business: string }) {
  const field = useId()
  const { refresh, refreshing } = useScreenRefresh()
  const [draft, setDraft] = useState(text)
  const [doing, setDoing] = useState<Gesture | null>(null)
  const [dropping, setDropping] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const working = doing !== null || refreshing
  const length = draft.trim().length
  const unfit = length === 0 || length > MAX_POST_LENGTH

  const run = async (gesture: Gesture) => {
    setDoing(gesture)
    setError(null)
    try {
      if (gesture === 'send') await ask(`${address}/publication`, 'POST', { text: draft })
      else if (gesture === 'keep') await ask(address, 'PUT', { text: draft })
      else await ask(address, 'DELETE')
      setDropping(false)
      refresh()
    } catch (refusal) {
      setError(reasonOf(refusal))
    } finally {
      setDoing(null)
    }
  }

  return (
    <div className="post-editor">
      <div>
        <label className="field-label" htmlFor={field}>Le texte, tel qu’il paraîtra sur la fiche</label>
        <textarea id={field} className="input post-editor__text" value={draft} rows={10} disabled={working} aria-describedby={`${field}-suite`} onChange={(event) => setDraft(event.target.value)} />
        <p id={`${field}-suite`} className="post-editor__facts">
          <span>Bouton « En savoir plus » vers <a href={link} target="_blank" rel="noopener noreferrer" className="page-panel__path">{linkLabel}</a></span>
          <span className={length > MAX_POST_LENGTH ? 'post-editor__over' : undefined}>{length} sur {MAX_POST_LENGTH} caractères</span>
        </p>
      </div>
      <div className="page-panel__gestures">
        <Button variant="primary" icon={Send} loading={doing === 'send'} disabled={working || unfit} onClick={() => run('send')}>Publier sur Google</Button>
        {draft !== text && <Button variant="secondary" loading={doing === 'keep'} disabled={working || unfit} onClick={() => run('keep')}>Garder ce texte</Button>}
        <Button variant="ghost" disabled={working} onClick={() => { setError(null); setDropping(true) }}>Écarter</Button>
      </div>
      {error && !dropping && <div role="alert"><FieldError>{error}</FieldError></div>}
      <ConfirmDialog open={dropping} title="Écarter ce post ?" subject={business} confirmLabel="Écarter" busy={doing === 'drop'} error={dropping ? error : null} onConfirm={() => run('drop')} onClose={() => setDropping(false)}>
        <p>Il ne paraîtra pas, et l’outil n’en écrira pas un qui dit la même chose. Le suivant portera sur un autre sujet.</p>
      </ConfirmDialog>
    </div>
  )
}
