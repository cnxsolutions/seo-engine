'use client'

import { useState } from 'react'
import { FieldError } from '@/components/ui'
import { useScreenRefresh } from '@/components/use-screen-refresh'
import { ask, reasonOf } from '../ask'

/** « Ne pas répondre »: the review is no longer waited for, here or on the home page. Undone the same way. */
export function ReviewGesture({ address, waiting, author }: { address: string; waiting: boolean; author: string }) {
  const { refresh, refreshing } = useScreenRefresh()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const working = saving || refreshing
  const label = waiting ? 'Ne pas répondre' : 'Y répondre finalement'

  const change = async () => {
    setSaving(true)
    setError(null)
    try {
      await ask(address, 'PATCH', { aside: waiting })
      refresh()
    } catch (refusal) {
      setError(reasonOf(refusal))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <button type="button" className="btn-link review-line__gesture" disabled={working} aria-busy={working || undefined} aria-label={`${label}, avis de ${author}`} onClick={change}>
        {label}
      </button>
      {error && <div role="alert"><FieldError>{error}</FieldError></div>}
    </>
  )
}
