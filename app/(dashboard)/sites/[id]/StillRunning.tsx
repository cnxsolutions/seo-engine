'use client'

import { useEffect, type ReactNode } from 'react'
import { useScreenRefresh } from '@/components/use-screen-refresh'

const LOOK_AGAIN_MS = 15_000

/** While the server works behind its answer, the screen looks again by itself. */
export function StillRunning({ children }: { children: ReactNode }) {
  const { refresh } = useScreenRefresh()
  useEffect(() => {
    const timer = setInterval(refresh, LOOK_AGAIN_MS)
    return () => clearInterval(timer)
  }, [refresh])
  return <p className="meta" role="status">{children} Vous pouvez quitter cet écran.</p>
}
