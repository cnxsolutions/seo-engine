'use client'

import Link from 'next/link'
import type { UpcomingPage } from '@/lib/home/read-subjects'
import { counted, type HomeCampaign } from '@/lib/home/state'
import { clockLabel, dayLabel, longDay } from '@/lib/keywords/labels'
import { pagesHref } from '@/lib/pages/state'
import { useShowMore } from './use-show-more'

const ROWS = 10

/** The pages that have their day, and those written that are not online yet. */
export function UpcomingPages({ campaign, pages, minutes, waiting, autoPublish, now }: {
  campaign: HomeCampaign
  /** By day. */
  pages: readonly UpcomingPage[]
  /** The hour of the campaign. */
  minutes: number
  /** Chosen subjects the days of the plan leave out. */
  waiting: number
  autoPublish: boolean
  now: Date
}) {
  const { shown, more } = useShowMore(pages, ROWS)
  if (pages.length === 0) return null
  const last = pages.findLast(({ state }) => state === 'planned')

  return (
    <section id="pages-prevues" className="subjects__section" aria-labelledby="upcoming">
      <div className="subjects__head">
        <h3 id="upcoming" className="subjects__title">Pages prévues</h3>
        <Link href={pagesHref(campaign.site.id, { vue: 'calendrier' })} className="btn-link subject-link">Voir le calendrier</Link>
      </div>
      {!campaign.active && <p className="subjects__text">La campagne est en pause. À la reprise, ces pages auront de nouvelles dates, à partir du lendemain.</p>}
      <ul className="panel subject-rows subject-rows--pages">
        {shown.map((page) => (
          <UpcomingRow key={page.id} page={page} siteId={campaign.site.id} active={campaign.active} minutes={minutes} autoPublish={autoPublish} now={now} />
        ))}
      </ul>
      {more}
      {waiting > 0 && last && campaign.active && (
        <p className="subjects__text">
          {counted(waiting, 'autre')} {waiting > 1 ? 'recherches choisies auront leur page' : 'recherche choisie aura sa page'} après : les jours
          d’écriture sont tous pris jusqu’au {longDay(last.day)}.
        </p>
      )}
    </section>
  )
}

function UpcomingRow({ page: { keyword, day, state, fromClient, brief }, siteId, active, minutes, autoPublish, now }: {
  page: UpcomingPage
  siteId: string
  active: boolean
  minutes: number
  autoPublish: boolean
  now: Date
}) {
  const figures: Readonly<Record<UpcomingPage['state'], { value: string; unit: string }>> = {
    planned: active ? { value: capital(dayLabel(day, now)), unit: `à ${clockLabel(minutes)}` } : { value: 'En pause', unit: 'date à venir' },
    writing: { value: 'En cours', unit: 'la page s’écrit' },
    written: { value: 'Écrite', unit: autoPublish ? 'mise en ligne automatique' : 'à relire' },
    failed: { value: 'Non écrite', unit: 'l’écriture a échoué' },
  }
  const { value, unit } = figures[state]
  return (
    <li className="subject-row">
      <div className="subject-row__main">
        <h4 className="subject__name">{brief?.title ?? keyword}</h4>
        {brief && (
          <p className="subject-row__text">
            Pour la recherche « {keyword} », à l’adresse {brief.path}{fromClient && ', demandée par votre client'}.
          </p>
        )}
        {brief && brief.outline.length > 0 && (
          <details className="subject__details">
            <summary>Plan de la page</summary>
            <ul className="subject__variants">{brief.outline.map((line, index) => <li key={index}>{line.replace(/^H\d\s*:\s*/i, '')}</li>)}</ul>
          </details>
        )}
      </div>
      <p className="subject-figure">
        <span className="subject-figure__value">{value}</span>
        <span className="subject-figure__unit">{unit}</span>
      </p>
      <div className="subject-row__actions">
        {state === 'written' && !autoPublish && <Link href={pagesHref(siteId, { etat: 'a-relire' })} className="btn-secondary subject-choice">Relire</Link>}
        {state === 'failed' && <Link href={pagesHref(siteId, { etat: 'refusees' })} className="btn-secondary subject-choice">Voir pourquoi</Link>}
      </div>
    </li>
  )
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
