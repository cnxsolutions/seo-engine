'use client'

// ─────────────────────────────────────────────────────────────────────────────
// La liste des pages : une ligne, un geste, et ce qu'il est devenu
//
// Une page publiée change de place dans la liste, ou la quitte : ce qu'elle est
// devenue se dit donc au pied de l'écran, jamais dans sa ligne.
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { TODO_CHANGED } from '@/components/Sidebar'
import { Notice } from '@/components/ui'
import type { Sent } from '@/lib/pages/publication'
import type { SitePage } from '@/lib/pages/state'
import { PageRow } from './PageRow'

/** A page is written in a few minutes, and leaves at the next pass. */
const REFRESH_MS = 30_000

export function PagesList({ siteId, pages, now }: { siteId: string; pages: readonly SitePage[]; now: string }) {
  const router = useRouter()
  const [outcome, setOutcome] = useState<Sent | null>(null)

  const moving = pages.some(({ state }) => state === 'writing' || state === 'ready')
  useEffect(() => {
    if (!moving) return
    const timer = setInterval(() => {
      if (!document.hidden) router.refresh()
    }, REFRESH_MS)
    return () => clearInterval(timer)
  }, [moving, router])

  /** The server is read again; the home's count follows. */
  const done = useCallback((sent: Sent) => {
    setOutcome(sent)
    window.dispatchEvent(new Event(TODO_CHANGED))
    router.refresh()
  }, [router])

  return (
    <>
      <ul className="panel page-rows">
        {pages.map((page) => <PageRow key={page.id} siteId={siteId} page={page} year={now.slice(0, 4)} onDone={done} />)}
      </ul>
      <div className="pages__dock" role="status">
        {outcome && <Notice tone={outcome.tone} title={outcome.title} body={outcome.body} onDismiss={() => setOutcome(null)} />}
      </div>
    </>
  )
}
