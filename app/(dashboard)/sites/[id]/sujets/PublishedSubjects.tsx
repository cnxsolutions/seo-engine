'use client'

// ─────────────────────────────────────────────────────────────────────────────
// Les sujets publiés, et ce qu'ils ont rapporté (M6, MES-1 et MES-2)
//
// Chaque page est relue à 30, 60 et 90 jours : Google la montre-t-il, à quelle
// place, et que faire. Le verdict est celui de l'onglet « Résultats ».
// Les mesures se lisent quand la liste s'ouvre, jamais avec l'écran.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import Link from 'next/link'
import { TONE_BADGE } from '@/components/tone-badge'
import { Notice, formatDayLong, formatMetric } from '@/components/ui'
import { ordinal } from '@/lib/google/rank'
import type { TrackingMonth } from '@/lib/google/tracking'
import type { StoredSubject } from '@/lib/keywords/campaign-store'
import type { CampaignResults, SubjectResult } from '@/lib/keywords/results'

/** Thirty days each, from the publication; short enough for three columns on a phone. */
const MONTHS = ['1er mois', '2e mois', '3e mois']

const UNREADABLE = 'Les mesures n’ont pas pu être lues. Réessayez dans un instant.'

type Reading = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; measures: CampaignResults }

async function readResults(campaignId: string): Promise<Reading> {
  try {
    const response = await fetch(`/api/campaigns/${campaignId}/keywords/results`)
    const data = await response.json().catch(() => null)
    if (response.ok && data) return { status: 'ready', measures: data }
    return { status: 'error', message: data?.error ?? UNREADABLE }
  } catch {
    return { status: 'error', message: 'Impossible de joindre le serveur.' }
  }
}

export function PublishedSubjects({ campaignId, siteId, subjects }: {
  campaignId: string
  siteId: string
  subjects: readonly StoredSubject[]
}) {
  const [reading, setReading] = useState<Reading>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let left = false
    readResults(campaignId).then((result) => {
      if (!left) setReading(result)
    })
    return () => {
      left = true
    }
  }, [campaignId, attempt])

  const retry = () => {
    setReading({ status: 'loading' })
    setAttempt((count) => count + 1)
  }

  if (reading.status === 'error') {
    return <Notice tone="critical" title="Mesures illisibles" body={reading.message} action={{ label: 'Réessayer', onClick: retry }} />
  }
  if (reading.status === 'loading') {
    return (
      <p className="subjects__text" role="status">Lecture des mesures…</p>
    )
  }

  const { measures } = reading
  const order = new Map(measures.results.map((result, index) => [result.subjectId, { index, result }]))
  const rows = subjects
    .map((subject) => ({ subject, found: order.get(subject.id) }))
    .sort((a, b) => (a.found?.index ?? Infinity) - (b.found?.index ?? Infinity))

  return (
    <>
      <p className="subjects__text">
        {measures.lastDataDate
          ? `Mesures de Google jusqu’au ${formatDayLong(measures.lastDataDate)}, mois par mois depuis la publication de chaque page. `
          : 'Google n’a encore rien mesuré pour ce site : aucune page ne peut être jugée. '}
        <Link href={`/sites/${siteId}/resultats`} className="btn-link">
          {measures.lastDataDate ? 'Voir les recherches qui les montrent' : 'Ouvrir les résultats du site'}
        </Link>
      </p>
      <ul className="subject-results">
        {rows.map(({ subject, found }) => (
          <PublishedSubject key={subject.id} name={subject.main_keyword} result={found?.result ?? null} judged={measures.lastDataDate !== null} />
        ))}
      </ul>
    </>
  )
}

/** `judged`: Search Console holds something for the site. Without it a page has an age, never a verdict. */
function PublishedSubject({ name, result, judged }: { name: string; result: SubjectResult | null; judged: boolean }) {
  if (!result) {
    return (
      <li className="subject-result">
        <h4 className="subject__name">{name}</h4>
        <p className="meta">Page plus ancienne ou retirée : elle n’est plus suivie ici.</p>
      </li>
    )
  }
  const { interpretation, months } = result
  return (
    <li className="subject-result">
      <h4 className="subject__name">
        {name}
        {judged && <span className={TONE_BADGE[interpretation.tone]}>{interpretation.label}</span>}
      </h4>
      <p className="meta">
        Publiée le {formatDayLong(result.publishedAt)}, il y a {result.daysLive} jour{result.daysLive > 1 ? 's' : ''}{' · '}
        <a href={result.pageUrl} target="_blank" rel="noreferrer" className="btn-link">
          Voir la page <ArrowUpRight size={12} aria-hidden="true" />
        </a>
      </p>
      {judged && (
        <>
          <div className="scroll-x">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col"><span className="sr-only">Mesure</span></th>
                  {months.map((month, index) => (
                    <th key={index} scope="col" className="cell-num">
                      {MONTHS[index]}
                      {month.state === 'running' && <span className="subject-result__running">en cours</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <MonthRow label="Affichages" months={months} value={(month) => formatMetric(month.impressions)} />
                <MonthRow label="Clics" months={months} value={(month) => formatMetric(month.clicks)} />
                <MonthRow label="Place" months={months} value={(month) => (month.position === null ? '—' : ordinal(month.position))} />
              </tbody>
            </table>
          </div>
          <p className="meta">{interpretation.explanation}</p>
          <p className="meta">{interpretation.action}</p>
        </>
      )}
    </li>
  )
}

function MonthRow({ label, months, value }: { label: string; months: readonly TrackingMonth[]; value: (month: TrackingMonth) => string }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      {months.map((month, index) => <td key={index} className="cell-num">{month.state === 'upcoming' ? '—' : value(month)}</td>)}
    </tr>
  )
}
