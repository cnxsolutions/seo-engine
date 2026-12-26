'use client'

import { useEffect } from 'react'
import { useScreenRefresh } from '@/components/use-screen-refresh'

const LOOK_AGAIN_MS = 15_000

/** While the measure runs, the places appear as they are read: the screen looks again by itself. */
export function MeasureRunning({ minutes }: { minutes: number }) {
  const { refresh } = useScreenRefresh()
  useEffect(() => {
    const timer = setInterval(refresh, LOOK_AGAIN_MS)
    return () => clearInterval(timer)
  }, [refresh])
  return <p className="meta" role="status">Mesure en cours, environ {minutes > 1 ? `${minutes} minutes` : 'une minute'}. Vous pouvez quitter cet écran.</p>
}
