'use client'

import { useCallback, useEffect, useReducer, useTransition } from 'react'
import { useRouter } from 'next/navigation'

/** Longer than most answers of the server, short enough to go unnoticed. */
const NUDGE_MS = 250

/**
 * Reads the screen again from the server after a gesture, and makes sure what
 * came back is shown.
 *
 * `router.refresh()` alone may leave the new screen waiting until the next
 * click: the React shipped with Next 16.1 can lose track of a streamed part that
 * arrives at once (facebook/react#35518), one time out of two on a fast answer.
 * Any other update makes it look again, so one is sent until it is done. To be
 * dropped with a version of Next that carries the fix.
 */
export function useScreenRefresh(): { refresh: () => void; refreshing: boolean } {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const [, nudge] = useReducer((count: number) => count + 1, 0)

  useEffect(() => {
    if (!refreshing) return
    const timer = setInterval(nudge, NUDGE_MS)
    return () => clearInterval(timer)
  }, [refreshing])

  const refresh = useCallback(() => startRefresh(() => router.refresh()), [router])
  return { refresh, refreshing }
}
