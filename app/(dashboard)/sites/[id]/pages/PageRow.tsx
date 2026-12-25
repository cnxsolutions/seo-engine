'use client'

import { useId, useState } from 'react'
import type { Sent } from '@/lib/pages/publication'
import { PAGE_BADGES, type PageState, type SitePage } from '@/lib/pages/state'
import { PagePanel } from './PagePanel'

const OPENS: Readonly<Record<PageState, string>> = {
  review: 'Relire',
  writing: 'Voir le plan',
  planned: 'Voir le plan',
  ready: 'Lire',
  unseen: 'Voir pourquoi',
  refused: 'Voir pourquoi',
  failed: 'Voir pourquoi',
  online: 'Détails',
}

export function PageRow({ siteId, page, year, onDone }: { siteId: string; page: SitePage; year: string; onDone: (sent: Sent) => void }) {
  const [open, setOpen] = useState(false)
  const panel = useId()
  const badge = PAGE_BADGES[page.state]
  const { value, unit } = dayLabels(page, year)
  const toggle = { type: 'button', 'aria-expanded': open, 'aria-controls': panel, onClick: () => setOpen(!open) } as const
  const label = open ? 'Fermer' : OPENS[page.state]

  return (
    <li id={`page-${page.id}`} className="page-row">
      <div className="page-row__line">
        <p className="page-row__day">
          <span className="page-row__date">{value}</span>
          <span className="page-row__weekday">{unit}</span>
        </p>
        <div className="page-row__main">
          <h3 className="page-row__title">{page.title}</h3>
          <p className="page-row__text">
            {page.sentence}
            {page.url && <> · <button {...toggle} className="btn-link page-row__details">{label}</button></>}
          </p>
        </div>
        <span className={`badge badge-${badge.tone} page-row__badge`}>{badge.label}</span>
        {page.url
          ? <a href={page.url} target="_blank" rel="noopener noreferrer" className="btn-secondary page-row__action">Ouvrir la page</a>
          : <button {...toggle} className="btn-secondary page-row__action">{label}</button>}
      </div>
      <div id={panel} hidden={!open}>
        {open && <PagePanel siteId={siteId} page={page} onDone={onDone} />}
      </div>
    </li>
  )
}

/** « 24 déc. », « jeudi »; the year in place of the weekday when it is another one. */
function dayLabels({ day, state }: SitePage, year: string): { value: string; unit: string } {
  if (!day) return state === 'planned' ? { value: 'En pause', unit: 'date à venir' } : { value: 'Sans date', unit: '' }
  const date = new Date(`${day}T00:00:00Z`)
  const say = (options: Intl.DateTimeFormatOptions) => date.toLocaleDateString('fr-FR', { ...options, timeZone: 'UTC' })
  return { value: say({ day: 'numeric', month: 'short' }), unit: day.startsWith(year) ? say({ weekday: 'long' }) : day.slice(0, 4) }
}
