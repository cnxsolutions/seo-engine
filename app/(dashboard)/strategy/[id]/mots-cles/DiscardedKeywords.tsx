'use client'

import { useState } from 'react'
import { Button } from '@/components/ui'
import type { StoredKeyword } from '@/lib/keywords/campaign-store'
import { volumeLabel } from '@/lib/keywords/labels'
import { DISCARD_LABELS, type DiscardReason } from '@/src/core/domain/keywords/selection'

/** Counted, not listed: a broad trade leaves more than a thousand of them. */
const COUNTED_ONLY: ReadonlySet<DiscardReason> = new Set<DiscardReason>(['volume', 'plafond'])

/** What the last research set aside by itself, per reason; each list is read when it is opened. */
export function DiscardedKeywords({ campaignId, counts }: { campaignId: string; counts: Partial<Record<DiscardReason, number>> }) {
  const reasons = (Object.entries(counts) as Array<[DiscardReason, number]>).sort((a, b) => b[1] - a[1])
  if (reasons.length === 0) return null
  return (
    <section className="discarded">
      <h2 className="card-title">Mots-clés écartés par la recherche</h2>
      {reasons.map(([reason, count]) =>
        COUNTED_ONLY.has(reason)
          ? <p key={reason} className="discarded__reason">{DISCARD_LABELS[reason]} <span className="tabs__count">{count}</span></p>
          : <ReasonGroup key={reason} campaignId={campaignId} reason={reason} count={count} />
      )}
    </section>
  )
}

function ReasonGroup({ campaignId, reason, count }: { campaignId: string; reason: DiscardReason; count: number }) {
  const [keywords, setKeywords] = useState<StoredKeyword[]>([])
  const [more, setMore] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadNext = async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/keywords/discarded?reason=${reason}&offset=${keywords.length}`)
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error)
      setKeywords((current) => [...current, ...data.keywords])
      setMore(data.more)
    } catch {
      setError('La liste n’a pas pu être lue.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <details className="discarded__reason" onToggle={(event) => event.currentTarget.open && keywords.length === 0 && !loading && loadNext()}>
      <summary>{DISCARD_LABELS[reason]} <span className="tabs__count">{count}</span></summary>
      <ul className="meta subject__variants">
        {keywords.map((keyword) => (
          <li key={keyword.keyword}>
            <strong>{keyword.keyword}</strong> — {volumeLabel(keyword)}{keyword.detail ? ` (${keyword.detail})` : ''}
          </li>
        ))}
      </ul>
      {error && <p className="field-error" role="alert">{error}</p>}
      {(more || error) && <Button variant="ghost" size="sm" loading={loading} onClick={loadNext}>{error ? 'Réessayer' : 'Voir plus'}</Button>}
    </details>
  )
}
