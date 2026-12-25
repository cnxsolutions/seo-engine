'use client'

import { useState } from 'react'
import { TODO_CHANGED } from '@/components/Sidebar'
import { Button, FieldError } from '@/components/ui'
import { useScreenRefresh } from '@/components/use-screen-refresh'
import type { Todo } from '@/lib/home/state'

/** The one button of a line: it opens the screen, or does it on the spot and the line leaves. */
export function TodoButton({ action, about, primary }: { action: Todo['action']; about: string; primary: boolean }) {
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { refresh, refreshing } = useScreenRefresh()
  const variant = primary ? 'primary' : 'secondary'
  const ariaLabel = `${action.label} : ${about}`

  if ('href' in action) return <Button variant={variant} href={action.href} ariaLabel={ariaLabel} className="home-row__button">{action.label}</Button>

  const send = async () => {
    setSending(true)
    setError(null)
    try {
      const response = await fetch(action.post, { method: 'POST' })
      if (!response.ok) {
        const { error: reason } = await response.json().catch(() => ({ error: null }))
        setError(reason ?? `Erreur ${response.status}`)
        return
      }
      window.dispatchEvent(new Event(TODO_CHANGED))
      refresh()
    } catch {
      setError('Impossible de joindre le serveur.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="home-row__action">
      <Button variant={variant} loading={sending || refreshing} onClick={send} ariaLabel={ariaLabel} className="home-row__button">{action.label}</Button>
      <div role="alert">{error && <FieldError>{error}</FieldError>}</div>
    </div>
  )
}
