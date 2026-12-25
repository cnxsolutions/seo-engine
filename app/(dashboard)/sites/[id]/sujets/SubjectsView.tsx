'use client'

// ─────────────────────────────────────────────────────────────────────────────
// L'écran d'une campagne : choisir, lancer, suivre
//
// Un choix s'affiche tout de suite ; le serveur le confirme, ou il est défait et
// l'écran dit pourquoi. Tout ce qui en dépend (les étapes, le nombre de pages à
// écrire) suit le choix, par les fonctions que lit aussi l'accueil (lib/home).
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { TODO_CHANGED } from '@/components/Sidebar'
import { Notice } from '@/components/ui'
import { useScreenRefresh } from '@/components/use-screen-refresh'
import { countAgain, groupSubjects, outranksThePlan, withDecisions, type Decisions } from '@/lib/home/choices'
import type { SubjectsScreen } from '@/lib/home/read-subjects'
import { searchesToAskAgain, toPlan } from '@/lib/home/state'
import { campaignSteps, writingOffer } from '@/lib/home/steps'
import type { StoredKeyword, SubjectDecision } from '@/lib/keywords/campaign-store'
import { researchState } from '@/lib/keywords/labels'
import { ask, reasonOf } from '../ask'
import { CampaignCard } from './CampaignCard'
import { CoveredSubjects, PublishedPages, RefusedSearches } from './DecidedSubjects'
import { ResearchNotices } from './ResearchNotices'
import { SubjectChoices } from './SubjectChoices'
import { UpcomingPages } from './UpcomingPages'
import { WritingBar, type Launch } from './WritingBar'

/** A research moves by the hour, a page is written in a few minutes. */
const REFRESH_MS = 30_000

export function SubjectsView({ screen, now: readAt }: { screen: SubjectsScreen; now: string }) {
  const { setup, siteUrl, keywords, discarded, upcoming, requests, planFull, days, minutes } = screen
  const { id, site, research } = screen.campaign
  const { refresh: readAgain } = useScreenRefresh()
  const now = useMemo(() => new Date(readAt), [readAt])
  const [decisions, setDecisions] = useState<Decisions>(new Map())
  const [launch, setLaunch] = useState<Launch>({ status: 'idle' })
  const [error, setError] = useState<string | null>(null)
  const pending = useRef(new Set<string>())

  const subjects = useMemo(() => withDecisions(screen.subjects, decisions), [screen.subjects, decisions])
  const groups = groupSubjects(subjects, decisions)
  const campaign = countAgain(screen.campaign, subjects)
  const variantsOf = useMemo(() => bySubject(keywords), [keywords])
  const offer = writingOffer({ campaign, requests, planFull, outranks: outranksThePlan(subjects), days, minutes, now })
  const researching = researchState(campaign, now)?.running ?? false
  const locked = research?.status === 'building' || launch.status === 'running'

  /** The server is read again; the home's count follows. */
  const refresh = useCallback(() => {
    window.dispatchEvent(new Event(TODO_CHANGED))
    readAgain()
  }, [readAgain])

  const moving = researching || campaign.pages.writing > 0
  useEffect(() => {
    if (!moving) return
    const timer = setInterval(() => {
      if (!document.hidden) readAgain()
    }, REFRESH_MS)
    return () => clearInterval(timer)
  }, [moving, readAgain])

  const decide = async (ids: readonly string[], decision: SubjectDecision) => {
    const asked = ids.filter((subject) => !pending.current.has(subject))
    if (locked || asked.length === 0) return
    asked.forEach((subject) => pending.current.add(subject))
    const undo = (undone: readonly string[]) =>
      setDecisions((current) => {
        const next = new Map(current)
        for (const subject of undone) {
          const before = decisions.get(subject)
          if (before) next.set(subject, before)
          else next.delete(subject)
        }
        return next
      })

    setError(null)
    setLaunch({ status: 'idle' })
    setDecisions((current) => new Map([...current, ...asked.map((subject) => [subject, decision] as const)]))
    try {
      const { changed } = await ask<{ changed: string[] }>(`/api/campaigns/${id}/keywords`, 'PATCH', { decision, subjectIds: asked })
      window.dispatchEvent(new Event(TODO_CHANGED))
      const refused = asked.filter((subject) => !changed.includes(subject))
      if (refused.length === 0) return
      undo(refused)
      const what = refused.length > 1 ? `${refused.length} choix n’ont pas été enregistrés` : 'Ce choix n’a pas été enregistré'
      setError(`${what} : une autre campagne du site a déjà pris la recherche, ou sa page est déjà prévue.`)
      readAgain()
    } catch (reason) {
      undo(asked)
      setError(reasonOf(reason))
    } finally {
      asked.forEach((subject) => pending.current.delete(subject))
    }
  }

  const launchWriting = async () => {
    setError(null)
    setLaunch({ status: 'running' })
    try {
      const { pages } = await ask<{ pages: number }>(`/api/campaigns/${id}/writing`, 'POST')
      setLaunch({ status: 'done', pages })
      refresh()
    } catch (reason) {
      setLaunch({ status: 'failed', reason: reasonOf(reason) })
    }
  }

  return (
    <div className="subjects">
      <CampaignCard
        campaign={campaign}
        steps={campaignSteps(campaign, setup, now)}
        hasRefused={groups.refused.length > 0 || discarded !== null}
        canResearch={campaign.offerValidated && research !== null && !researching}
        onChanged={refresh}
      />
      <ResearchNotices campaign={campaign} todos={searchesToAskAgain([campaign])} now={now} onChanged={refresh} />

      <SubjectChoices
        campaign={campaign}
        subjects={groups.open}
        nameOf={new Map(subjects.map((subject) => [subject.id, subject.main_keyword]))}
        variantsOf={variantsOf}
        researched={discarded !== null}
        locked={locked}
        onDecide={decide}
        onMerged={refresh}
      />
      <UpcomingPages campaign={campaign} pages={upcoming} minutes={minutes} waiting={offer ? 0 : toPlan(campaign)} autoPublish={screen.autoPublish} now={now} />
      <CoveredSubjects subjects={groups.covered} siteUrl={siteUrl} />
      <PublishedPages campaignId={id} siteId={site.id} subjects={groups.published} />
      <RefusedSearches campaignId={id} subjects={groups.refused} discarded={discarded} locked={locked} onDecide={decide} />

      <div className="subjects__dock">
        {error && <Notice tone="critical" title="Choix non enregistré" body={error} onDismiss={() => setError(null)} />}
        <WritingBar offer={offer} launch={launch} next={campaign.pages.next} campaignId={id} now={now} onLaunch={launchWriting} />
      </div>
    </div>
  )
}

function bySubject(keywords: readonly StoredKeyword[]): Map<string, StoredKeyword[]> {
  const groups = new Map<string, StoredKeyword[]>()
  for (const keyword of keywords) {
    if (!keyword.subject_id) continue
    const known = groups.get(keyword.subject_id)
    if (known) known.push(keyword)
    else groups.set(keyword.subject_id, [keyword])
  }
  return groups
}
