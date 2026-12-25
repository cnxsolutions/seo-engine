'use client'

import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui'

/** A long list, a screenful at a time. */
export function useShowMore<T>(items: readonly T[], size: number): { shown: readonly T[]; more: ReactNode } {
  const [count, setCount] = useState(size)
  const left = items.length - count
  return {
    shown: items.slice(0, count),
    more: left > 0 && (
      <div className="subjects__more">
        <Button variant="secondary" size="sm" onClick={() => setCount(count + size)}>
          {left > size ? `Voir les ${size} suivantes` : left > 1 ? `Voir les ${left} dernières` : 'Voir la dernière'}
        </Button>
      </div>
    ),
  }
}
