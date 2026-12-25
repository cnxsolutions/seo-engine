'use client'

import { useState } from 'react'
import { Search } from 'lucide-react'
import { Button, Notice } from '@/components/ui'
import type { HomeCampaign, Todo } from '@/lib/home/state'
import { researchState } from '@/lib/keywords/labels'
import { ask, reasonOf } from '../ask'

/** What stands between the campaign and a list to choose from, and the button that settles it. */
export function ResearchNotices({ campaign, todos, now, onChanged }: {
  campaign: HomeCampaign
  /** The searches to ask again, as the home page says them (searchesToAskAgain). */
  todos: readonly Todo[]
  now: Date
  onChanged: () => void
}) {
  const { id, offerValidated, research, lacking } = campaign
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const post = async (url: string) => {
    if (asking) return
    setAsking(true)
    setError(null)
    try {
      await ask(url, 'POST')
      onChanged()
    } catch (reason) {
      setError(reasonOf(reason))
    } finally {
      setAsking(false)
    }
  }
  const relaunch = { label: 'Relancer', onClick: () => post(`/api/campaigns/${id}/keywords`) }
  const refusal = error && <Notice tone="critical" title="Recherche non lancée" body={error} onDismiss={() => setError(null)} />

  if (!offerValidated) {
    return (
      <Notice
        tone="warning"
        title="Validez d’abord la fiche offre"
        body="Elle dit ce que vend l’entreprise : c’est à partir d’elle que l’outil trouve les recherches qui la concernent, et écarte les autres."
        action={{ label: 'Ouvrir la fiche', href: `/strategy/${id}/offre` }}
      />
    )
  }
  if (!research) {
    return (
      <section className="panel subject-start" aria-labelledby="research-start">
        <h3 id="research-start" className="subjects__title">Trouver ce que vos clients cherchent</h3>
        <p className="subjects__text">
          L’outil part des mots-clés de la campagne, des services de la fiche offre et des villes servies. Google dit combien de
          personnes font chaque recherche. Comptez un à deux jours, puis choisissez ici les pages à écrire.
        </p>
        {refusal}
        <div>
          <Button icon={Search} loading={asking} onClick={() => post(`/api/campaigns/${id}/keywords`)}>Lancer la recherche</Button>
        </div>
      </section>
    )
  }

  const state = researchState(campaign, now)
  /** Said by its own notice: what the list lacks, or what to know before reading it. */
  const note = research.status === 'built' ? research.detail : null
  return (
    <>
      {state && (state.running || research.subjects_count === 0) && <Notice tone={state.tone} title={state.title} body={state.body ?? undefined} />}
      {note
        ? <Notice tone="warning" title="À savoir avant de choisir" body={note} action={lacking ? relaunch : undefined} />
        : todos.map(({ id: todo, title, body, action }) => (
          <Notice
            key={todo}
            tone={research.status === 'failed' ? 'critical' : 'warning'}
            title={title}
            body={body}
            action={'post' in action ? { label: action.label, onClick: () => post(action.post) } : action}
          />
        ))}
      {refusal}
    </>
  )
}
