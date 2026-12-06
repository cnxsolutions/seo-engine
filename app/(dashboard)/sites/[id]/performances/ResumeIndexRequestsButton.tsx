'use client'

import { useState } from 'react'
import { Play } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui'
import { ConfirmDialog } from '@/components/ConfirmDialog'

/**
 * `POST /api/indexing/session` — the indexer's Google session is back in
 * service, « Demander l'indexation » may go out again on every site.
 *
 * Confirmed first: pressed before signing in again, it only sends the next
 * request into the same wall — and a captcha met twice weighs more on the
 * owner's main Google account than once.
 */
export function ResumeIndexRequestsButton() {
  const router = useRouter()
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
        setError(data.error || `Reprise refusée (erreur ${res.status})`)
        return
      }
      setOpen(false)
      router.refresh()
    } catch {
      setError('Impossible de joindre le serveur')
    } finally {
      setWorking(false)
    }
  }

  return (
    <>
      <Button variant="secondary" size="sm" icon={Play} onClick={() => setOpen(true)}>
        Reprendre les demandes
      </Button>
      <ConfirmDialog
        open={open}
        title="Reprendre les demandes d’indexation ?"
        confirmLabel="Reprendre"
        confirmIcon={Play}
        tone="primary"
        busy={working}
        error={error}
        errorTitle="Demandes toujours arrêtées"
        onConfirm={resume}
        onClose={() => { setOpen(false); setError(null) }}
      >
        <p>À faire seulement après s’être reconnecté au compte Google sur le serveur.</p>
        <p>
          Les demandes repartent au prochain passage (10 h, 14 h ou 17 h 30), sur tous les sites. Si Google bloque
          encore, elles s’arrêtent de nouveau dès la première.
        </p>
      </ConfirmDialog>
    </>
  )
}
