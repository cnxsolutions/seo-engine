'use client'

import { ScanSearch } from 'lucide-react'
import { useState } from 'react'
import { Button, FieldError } from '@/components/ui'
import { useScreenRefresh } from '@/components/use-screen-refresh'

/** Asks the server to look at the site again, then shows the settings with what it found. */
export function CheckButton({ address, label, busy }: { address: string; label: string; busy: string }) {
  const { refresh, refreshing } = useScreenRefresh()
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const working = asking || refreshing

  const check = async () => {
    setAsking(true)
    setError(null)
    try {
      const response = await fetch(address, { method: 'POST' })
      const { error: refusal } = (await response.json().catch(() => ({}))) as { error?: string }
      if (response.ok) refresh()
      else setError(refusal ?? `Le serveur a répondu par une erreur (${response.status}).`)
    } catch {
      setError('Impossible de joindre le serveur.')
    } finally {
      setAsking(false)
    }
  }

  return (
    <div className="settings-check-action">
      <Button variant="secondary" icon={ScanSearch} loading={working} disabled={working} onClick={check}>{working ? busy : label}</Button>
      {error && <div role="alert"><FieldError>{error}</FieldError></div>}
    </div>
  )
}
