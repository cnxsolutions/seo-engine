'use client'

import { useId, useState, type FormEvent } from 'react'
import { Button, FieldError } from '@/components/ui'
import { useScreenRefresh } from '@/components/use-screen-refresh'
import type { KeywordChoice } from '@/lib/gbp/maps-state'

const MAX = 10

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

/** The searches to follow, by service, those typed by hand, and the town they are seen from. Saved at once; the first choice is measured straight away. */
export function MapsKeywordsForm({ siteId, groups, area, chosen }: {
  siteId: string
  groups: ReadonlyArray<{ service: string; choices: readonly KeywordChoice[] }>
  area: string
  chosen: boolean
}) {
  const field = useId()
  const { refresh, refreshing } = useScreenRefresh()
  const [ticked, setTicked] = useState(() => new Set(groups.flatMap(({ choices }) => choices.filter((choice) => choice.ticked).map(({ id }) => id))))
  const [typed, setTyped] = useState('')
  const [town, setTown] = useState(area)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const added = typed.split(',').map((text) => text.trim()).filter(Boolean)
  const count = ticked.size + added.length
  const working = saving || refreshing

  const toggle = (id: string) =>
    setTicked((before) => {
      const next = new Set(before)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    const refusal = await send(`/api/sites/${siteId}/maps-keywords`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keywords: [...ticked], added, area: town }),
    })
    setError(refusal ?? (chosen || count === 0 ? null : await send(`/api/sites/${siteId}/maps-positions`, { method: 'POST' })))
    setSaving(false)
    if (!refusal) refresh()
  }

  return (
    <form className="maps-form" onSubmit={save}>
      {groups.map(({ service, choices }) => (
        <fieldset key={service} className="maps-form__service">
          <legend className="field-label">{service}</legend>
          <div className="maps-form__choices">
            {choices.map(({ id, keyword }) => (
              <label key={id} className="maps-form__choice">
                <input type="checkbox" className="choice-box" checked={ticked.has(id)} disabled={working} onChange={() => toggle(id)} />
                {keyword}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="maps-form__fields">
        <div>
          <label className="field-label" htmlFor={`${field}-mots`}>Ajouter les vôtres</label>
          <input id={`${field}-mots`} className="input" value={typed} disabled={working} onChange={(event) => setTyped(event.target.value)} placeholder="séparés par une virgule" />
        </div>
        <div>
          <label className="field-label" htmlFor={`${field}-ville`}>Ville d’où regarder</label>
          <input id={`${field}-ville`} className="input" value={town} disabled={working} onChange={(event) => setTown(event.target.value)} placeholder="10000 Troyes, France" />
        </div>
      </div>
      <div className="maps-form__foot">
        <Button type="submit" variant="primary" loading={working} disabled={working || count > MAX || (count === 0 && !chosen)}>{chosen ? 'Enregistrer' : 'Suivre ces mots-clés'}</Button>
        <p className={`meta maps-form__count${count > MAX ? ' maps-form__count--over' : ''}`} aria-live="polite">{count} sur {MAX}{count > MAX ? ` : retirez-en ${count - MAX}` : ''}</p>
      </div>
      {error && <div role="alert"><FieldError>{error}</FieldError></div>}
    </form>
  )
}
