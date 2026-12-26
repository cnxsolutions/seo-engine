'use client'

import { useId, useState, type FormEvent } from 'react'
import { Button, FieldError } from '@/components/ui'
import { useScreenRefresh } from '@/components/use-screen-refresh'
import { POSTING_CHOICES } from '@/lib/gbp/posts-state'
import { ask, reasonOf } from '../ask'

type Posting = (typeof POSTING_CHOICES)[number]['id']

const RHYTHMS = [3, 7, 14, 30] as const
const rhythmName = (days: number) => (days === 7 ? 'Chaque semaine' : `Tous les ${days} jours`)

/** Who writes the posts of the profile, and how often. */
export function PostingForm({ siteId, posting, everyDays }: { siteId: string; posting: Posting; everyDays: number }) {
  const field = useId()
  const { refresh, refreshing } = useScreenRefresh()
  const [chosen, setChosen] = useState(posting)
  const [days, setDays] = useState(everyDays)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const working = saving || refreshing

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await ask(`/api/sites/${siteId}/profile`, 'PATCH', { posting: chosen, everyDays: days })
      refresh()
    } catch (refusal) {
      setError(reasonOf(refusal))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="profile-picker" onSubmit={save}>
      <div className="profile-picker__field">
        <label className="field-label" htmlFor={`${field}-qui`}>Posts de la fiche</label>
        <select id={`${field}-qui`} className="input" value={chosen} disabled={working} onChange={(event) => setChosen(event.target.value as Posting)}>
          {POSTING_CHOICES.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      </div>
      {chosen !== 'off' && (
        <div>
          <label className="field-label" htmlFor={`${field}-rythme`}>Rythme</label>
          <select id={`${field}-rythme`} className="input" value={days} disabled={working} onChange={(event) => setDays(Number(event.target.value))}>
            {[...new Set([...RHYTHMS, everyDays])].sort((a, b) => a - b).map((count) => <option key={count} value={count}>{rhythmName(count)}</option>)}
          </select>
        </div>
      )}
      <Button type="submit" variant="secondary" loading={working} disabled={working || (chosen === posting && days === everyDays)}>Enregistrer</Button>
      {error && <div role="alert" className="profile-picker__note"><FieldError>{error}</FieldError></div>}
    </form>
  )
}
