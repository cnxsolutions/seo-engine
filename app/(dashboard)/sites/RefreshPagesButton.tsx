'use client'

import { CheckCircle2, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, FieldError } from '@/components/ui'
import { useScreenRefresh } from '@/components/use-screen-refresh'
import type { RefreshJob } from '@/lib/existing/refresh'
import { counted } from '@/lib/home/state'
import './sites.css'

const POLL_MS = 3000

/**
 * Reads the site's pages again, nothing else (POST /api/sites/:id/crawl).
 *
 * It takes minutes on a real site and runs on the server: this follows it, picks
 * up a reading another tab started, and shows the new state once it is written.
 */
export function RefreshPagesButton({ siteId }: { siteId: string }) {
  const { refresh } = useScreenRefresh()
  const [job, setJob] = useState<RefreshJob | null>(null)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Seen running: only then does « done » mean new data to show. */
  const watched = useRef(false)

  const poll = useCallback(async function tick(): Promise<void> {
    try {
      const response = await fetch(`/api/sites/${siteId}/crawl`, { cache: 'no-store' })
      const data = (await response.json()) as { job: RefreshJob | null }
      setJob(data.job)
      if (data.job?.state === 'running') {
        watched.current = true
        timer.current = setTimeout(tick, POLL_MS)
      } else if (data.job?.state === 'done' && watched.current) {
        watched.current = false
        refresh()
      }
    } catch {
      setError('Impossible de suivre la lecture du site.')
    }
  }, [refresh, siteId])

  // A reading started elsewhere (another tab, an earlier visit) is shown, not started again.
  useEffect(() => {
    void poll()
    return () => { if (timer.current) clearTimeout(timer.current) }
  }, [poll])

  const start = async () => {
    setError(null)
    try {
      const response = await fetch(`/api/sites/${siteId}/crawl`, { method: 'POST' })
      const data = await response.json()
      if (!response.ok) {
        setError(data.error || `Le serveur a répondu par une erreur (${response.status}).`)
        return
      }
      setJob(data.job)
      timer.current = setTimeout(poll, POLL_MS)
    } catch {
      setError('Impossible de joindre le serveur.')
    }
  }

  const running = job?.state === 'running'
  const failure = error ?? (job?.state === 'failed' ? job.error ?? 'La lecture du site a échoué.' : null)

  return (
    <div className="settings-check-action">
      <Button variant="secondary" icon={RefreshCw} loading={running} onClick={start} disabled={running}>
        {running ? 'Lecture en cours…' : 'Relire le site'}
      </Button>
      {failure && <div role="alert"><FieldError>{failure}</FieldError></div>}
      {!failure && job?.state === 'done' && (
        <p className="meta settings-check-action__done" role="status">
          <CheckCircle2 size={12} aria-hidden="true" /> {counted(job.pagesRead ?? 0, 'page', 'lue')}{job.truncated ? ', le maximum par lecture' : ''}
        </p>
      )}
    </div>
  )
}
