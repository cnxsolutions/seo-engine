'use client'

import type { ReactNode } from 'react'
import { PenLine } from 'lucide-react'
import { Button } from '@/components/ui'
import { counted, pageTime, type HomeCampaign } from '@/lib/home/state'
import type { WritingOffer } from '@/lib/home/steps'

export type Launch = { status: 'idle' } | { status: 'running' } | { status: 'done'; pages: number } | { status: 'failed'; reason: string }

/** What the choices will become, and the one button that starts it. Follows the screen while something waits. */
export function WritingBar({ offer, launch, next, campaignId, now, onLaunch }: {
  offer: WritingOffer | null
  launch: Launch
  /** When the next planned page is written. */
  next: HomeCampaign['pages']['next']
  campaignId: string
  now: Date
  onLaunch: () => void
}) {
  if (launch.status === 'done') {
    const { pages } = launch
    return (
      <Bar
        title={pages > 0 ? `C’est lancé : ${counted(pages, 'page', 'prévue')}` : 'Aucune page à écrire'}
        body={pages > 0 ? next && `La première s’écrira ${pageTime(next, now)}.` : 'Votre site a déjà une page pour chaque recherche choisie.'}
        action={pages > 0 && <a href="#pages-prevues" className="btn-secondary">Voir les pages prévues</a>}
      />
    )
  }
  if (launch.status === 'running') {
    return (
      <Bar
        title="Préparation des pages"
        body="L’outil choisit le titre et le plan de chacune. Comptez une minute."
        action={<Button icon={PenLine} loading>Lancer l’écriture</Button>}
      />
    )
  }
  if (!offer) return null
  return (
    <Bar
      title={launch.status === 'failed' ? 'L’écriture n’a pas été lancée' : offer.title}
      body={launch.status === 'failed' ? launch.reason : offer.body}
      action={offer.blocked
        ? <Button variant="secondary" href={`/strategy/${campaignId}/edit`}>Modifier la campagne</Button>
        : <Button icon={PenLine} onClick={onLaunch}>{launch.status === 'failed' ? 'Réessayer' : 'Lancer l’écriture'}</Button>}
    />
  )
}

function Bar({ title, body, action }: { title: string; body: string | null; action: ReactNode }) {
  return (
    <div className="writing-bar">
      <div className="writing-bar__text" role="status">
        <p className="writing-bar__title">{title}</p>
        {body && <p className="writing-bar__body">{body}</p>}
      </div>
      {action}
    </div>
  )
}
