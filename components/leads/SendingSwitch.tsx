'use client'

// ─────────────────────────────────────────────────────────────────────────────
// The manual switch of the prospecting e-mails — MAIL-6
// ─────────────────────────────────────────────────────────────────────────────
//
// Pausing is immediate and asks nothing: stopping must never take two clicks.
// Resuming asks first, and says why: after an automatic pause, the cause is
// in Brevo, and resuming blind would only wait for the next complaint.

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Pause, Play } from 'lucide-react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui'
import { SENDING_TEXT } from '@/lib/leads/labels'

export function SendingSwitch({ paused }: { paused: boolean }) {
  const router = useRouter()
  const [, startRefresh] = useTransition()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  async function flip(action: 'pause' | 'resume'): Promise<boolean> {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/leads/envoi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      if (!response.ok) {
        setError(SENDING_TEXT.switchFailed)
        return false
      }
      startRefresh(() => router.refresh())
      return true
    } catch {
      setError(SENDING_TEXT.switchFailed)
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="leads-sending__switch">
      {paused ? (
        <Button size="sm" icon={Play} onClick={() => setConfirming(true)}>{SENDING_TEXT.resume}</Button>
      ) : (
        <Button size="sm" variant="secondary" icon={Pause} loading={busy} onClick={() => flip('pause')}>{SENDING_TEXT.pause}</Button>
      )}
      {error && !confirming && <p className="request-queue__error" role="alert">{error}</p>}

      <ConfirmDialog
        open={confirming}
        title={SENDING_TEXT.resumeTitle}
        confirmLabel={SENDING_TEXT.resume}
        confirmIcon={Play}
        tone="primary"
        busy={busy}
        error={error}
        errorTitle="Envoi toujours en pause"
        onConfirm={async () => {
          if (await flip('resume')) setConfirming(false)
        }}
        onClose={() => setConfirming(false)}
      >
        <p>{SENDING_TEXT.resumeBody}</p>
      </ConfirmDialog>
    </div>
  )
}
