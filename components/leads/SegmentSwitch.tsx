'use client'

// ─────────────────────────────────────────────────────────────────────────────
// The switch of one segment's automatic sending — SUIV-3
// ─────────────────────────────────────────────────────────────────────────────
//
// Like the sending's own switch: going back to validation by hand is
// immediate and asks nothing; going automatic asks first, and says what it
// changes. The server decides on the figures, whatever this button showed.

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Hand, Zap } from 'lucide-react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui'
import { TRACKING_TEXT } from '@/lib/leads/labels'
import type { ActivityGroup, Region } from '@/src/core/domain/leads/tracking'

interface SegmentSwitchProps {
  activityGroup: ActivityGroup
  region: Region
  label: string
  automatic: boolean
}

export function SegmentSwitch({ activityGroup, region, label, automatic }: SegmentSwitchProps) {
  const router = useRouter()
  const [, startRefresh] = useTransition()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  async function flip(action: 'on' | 'off'): Promise<boolean> {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/leads/segments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activityGroup, region, action }),
      })
      if (!response.ok) {
        const answer = (await response.json().catch(() => ({}))) as { error?: string }
        setError(answer.error ?? TRACKING_TEXT.failed)
        if (response.status === 409) startRefresh(() => router.refresh())
        return false
      }
      startRefresh(() => router.refresh())
      return true
    } catch {
      setError(TRACKING_TEXT.failed)
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="leads-segment__switch" role="group" aria-label={TRACKING_TEXT.actionsLabel(label)}>
      {automatic ? (
        <Button size="sm" variant="secondary" icon={Hand} loading={busy} onClick={() => flip('off')}>
          {TRACKING_TEXT.turnOff}
        </Button>
      ) : (
        <Button size="sm" icon={Zap} onClick={() => setConfirming(true)}>
          {TRACKING_TEXT.turnOn}
        </Button>
      )}
      {error && !confirming && <p className="request-queue__error" role="alert">{error}</p>}

      <ConfirmDialog
        open={confirming}
        title={TRACKING_TEXT.turnOnTitle}
        subject={label}
        confirmLabel={TRACKING_TEXT.turnOnConfirm}
        confirmIcon={Zap}
        tone="primary"
        busy={busy}
        error={error}
        errorTitle="Segment toujours en validation manuelle"
        onConfirm={async () => {
          if (await flip('on')) setConfirming(false)
        }}
        onClose={() => setConfirming(false)}
      >
        <p>{TRACKING_TEXT.turnOnBody}</p>
      </ConfirmDialog>
    </div>
  )
}
