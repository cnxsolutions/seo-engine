'use client'

import { useState } from 'react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui'
import { useScreenRefresh } from '@/components/use-screen-refresh'

/**
 * `POST /api/indexing/session` — the indexer's Google session is back in
 * service, « Demander l'indexation » may go out again on every site.
 *
 * Confirmed first: pressed before signing in again, it only sends the next
 * request into the same wall — and a captcha met twice weighs more on the
 * owner's main Google account than once.
 */
export function ResumeIndexRequestsButton() {
  const { refresh } = useScreenRefresh()
  const [open, setOpen] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const resume = async () => {
    setWorking(true)
    setError(null)
    try {
      const res = await fetch('/api/indexing/session', { method: 'POST' })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        setError(data.error || 'La reprise a été refusée.')
        return
      }
      setOpen(false)
      refresh()
    } catch {
      setError('Impossible de joindre le serveur.')
    } finally {
      setWorking(false)
    }
  }

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        Reprendre
      </Button>
      <ConfirmDialog
        open={open}
        title="Signaler à nouveau les pages à Google ?"
        confirmLabel="Reprendre"
        tone="primary"
        busy={working}
        error={error}
        errorTitle="Toujours arrêté"
        onConfirm={resume}
        onClose={() => { setOpen(false); setError(null) }}
      >
        <p>À faire seulement après s’être reconnecté au compte Google sur le serveur.</p>
        <p>
          L’outil reprend au prochain passage (10 h, 14 h ou 17 h 30), sur tous les sites. Si Google bloque encore, il
          s’arrête de nouveau à la première page.
        </p>
      </ConfirmDialog>
    </>
  )
}
