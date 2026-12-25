'use client'

import { useState } from 'react'
import { Check, Pause, Play } from 'lucide-react'
import Link from 'next/link'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { StatusBadge } from '@/components/ui'
import type { HomeCampaign } from '@/lib/home/state'
import type { CampaignStep } from '@/lib/home/steps'
import { ask, reasonOf } from '../ask'

const TONES: Readonly<Record<CampaignStep['tone'], string>> = {
  done: 'fait',
  current: 'en cours',
  yours: 'à vous de jouer',
  later: 'à venir',
}

/** Where the campaign stands, and what is done to it as a whole. */
export function CampaignCard({ campaign, steps, hasRefused, canResearch, onChanged }: {
  campaign: HomeCampaign
  steps: readonly CampaignStep[]
  /** The list of what was set aside is on the screen. */
  hasRefused: boolean
  canResearch: boolean
  onChanged: () => void
}) {
  const { id, name, active, offerValidated, subjects } = campaign
  const [asking, setAsking] = useState<'activity' | 'research' | null>(null)

  return (
    <section className="panel subject-campaign" aria-labelledby="campaign-name">
      <div className="subject-campaign__head">
        <div className="subject-campaign__title">
          <h3 id="campaign-name" className="subjects__title">{name}</h3>
          <StatusBadge status={active ? 'active' : 'inactive'} label={active ? 'Active' : 'En pause'} />
        </div>
        <div className="subject-campaign__actions">
          <button type="button" className="btn-link subject-link" onClick={() => setAsking('activity')}>{active ? 'Mettre en pause' : 'Reprendre'}</button>
          <Link href={`/strategy/${id}/edit`} className="btn-link subject-link">Modifier la campagne</Link>
        </div>
      </div>

      <ol className="subject-steps">
        {steps.map((step) => (
          <li key={step.id} className={`subject-step subject-step--${step.tone}`}>
            <span className="subject-step__mark" aria-hidden="true">{step.tone === 'done' && <Check size={13} strokeWidth={3} />}</span>
            <div className="subject-step__text">
              <p className="subject-step__title">{step.title} <span className="sr-only">({TONES[step.tone]})</span></p>
              <p className="subject-step__detail">{step.detail}</p>
              {step.id === 'offer' && (
                <Link href={`/strategy/${id}/offre`} className="btn-link subject-link">{offerValidated ? 'Relire la fiche' : 'Ouvrir la fiche'}</Link>
              )}
              {step.id === 'research' && hasRefused && <a href="#ecartees" className="btn-link subject-link">Voir les écartées</a>}
              {step.id === 'research' && canResearch && (
                <button type="button" className="btn-link subject-link" onClick={() => setAsking('research')}>Refaire la recherche</button>
              )}
            </div>
          </li>
        ))}
      </ol>

      {asking === 'activity' && (
        <ActionDialog
          title={active ? 'Mettre cette campagne en pause ?' : 'Reprendre cette campagne ?'}
          label={active ? 'Mettre en pause' : 'Reprendre'}
          icon={active ? Pause : Play}
          send={() => ask(`/api/campaigns/${id}/writing`, 'PATCH', { active: !active })}
          onDone={onChanged}
          onClose={() => setAsking(null)}
        >
          {active ? (
            <p>Plus aucune page ne s’écrira avant la reprise. Celles qui sont déjà écrites suivent leur cours, et vos choix restent.</p>
          ) : subjects.validated > 0 ? (
            <p>Les pages que vous avez choisies seront prévues à partir de demain : comptez une minute. Les pages prévues avant la pause que vous n’avez pas choisies ne s’écriront pas.</p>
          ) : (
            <p>Aucune page n’est choisie : rien ne s’écrira avant votre choix. Les pages prévues avant la pause ne s’écriront pas.</p>
          )}
        </ActionDialog>
      )}
      {asking === 'research' && (
        <ActionDialog
          title="Refaire la recherche ?"
          label="Refaire la recherche"
          send={() => ask(`/api/campaigns/${id}/keywords`, 'POST')}
          onDone={onChanged}
          onClose={() => setAsking(null)}
        >
          <p>
            L’outil demande de nouveau à Google ce que vos clients cherchent, à partir de la fiche offre et des mots-clés de la campagne.
            Comptez un à deux jours. Vos choix restent.{active && ' Tant que la campagne est active, il le fait seul chaque mois.'}
          </p>
        </ActionDialog>
      )}
    </section>
  )
}

/** Closes once the server said yes; a refusal is read in the dialog. */
function ActionDialog({ title, label, icon, send, onDone, onClose, children }: {
  title: string
  label: string
  icon?: React.ComponentProps<typeof ConfirmDialog>['confirmIcon']
  send: () => Promise<unknown>
  onDone: () => void
  onClose: () => void
  children: React.ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const confirm = async () => {
    setBusy(true)
    setError(null)
    try {
      await send()
      onDone()
      onClose()
    } catch (reason) {
      setError(reasonOf(reason))
      setBusy(false)
    }
  }

  return (
    <ConfirmDialog open title={title} confirmLabel={label} confirmIcon={icon} tone="primary" busy={busy} error={error} onConfirm={confirm} onClose={onClose}>
      {children}
    </ConfirmDialog>
  )
}
