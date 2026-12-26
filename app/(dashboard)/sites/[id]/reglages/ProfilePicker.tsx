'use client'

import { useId, useState } from 'react'
import { Button, FieldError } from '@/components/ui'
import { useScreenRefresh } from '@/components/use-screen-refresh'

export interface ProfileChoice {
  id: string
  label: string
}

const NONE = ''

async function send(address: string, init: RequestInit): Promise<string | null> {
  try {
    const response = await fetch(address, init)
    if (response.ok) return null
    const { error } = (await response.json().catch(() => ({}))) as { error?: string }
    return error ?? `Le serveur a répondu par une erreur (${response.status}).`
  } catch {
    return 'Impossible de joindre le serveur.'
  }
}

/** Links the site to one of the profiles, then reads it once: its figures are there when the button lets go. */
export function ProfilePicker({ siteId, choices, current, suggested }: { siteId: string; choices: readonly ProfileChoice[]; current: string | null; suggested: string | null }) {
  const field = useId()
  const { refresh, refreshing } = useScreenRefresh()
  const [chosen, setChosen] = useState(current ?? suggested ?? NONE)
  const [step, setStep] = useState<'linking' | 'reading' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const working = step !== null || refreshing
  const address = `/api/sites/${siteId}/profile`

  const link = async () => {
    setError(null)
    setStep('linking')
    const refusal = await send(address, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ profileId: chosen || null }) })
    if (!refusal && chosen) {
      setStep('reading')
      setError(await send(address, { method: 'POST' }))
    } else {
      setError(refusal)
    }
    setStep(null)
    refresh()
  }

  return (
    <div className="profile-picker">
      <div className="profile-picker__field">
        <label className="field-label" htmlFor={field}>Fiche de ce site</label>
        <select id={field} className="input" value={chosen} disabled={working} onChange={(event) => setChosen(event.target.value)}>
          <option value={NONE}>{current ? 'Aucune : ne plus la suivre' : 'Choisir…'}</option>
          {choices.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      </div>
      <Button variant="primary" loading={working} disabled={working || chosen === (current ?? NONE)} onClick={link}>
        {step === 'reading' ? 'Première lecture…' : current && !chosen ? 'Ne plus la suivre' : 'Relier'}
      </Button>
      {step === 'reading' && <p className="meta profile-picker__note" role="status">L’outil lit la fiche sur Google : une demi-minute.</p>}
      {error && <div role="alert" className="profile-picker__note"><FieldError>{error}</FieldError></div>}
    </div>
  )
}
