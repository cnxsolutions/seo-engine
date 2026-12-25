'use client'

// ─────────────────────────────────────────────────────────────────────────────
// Les mots-clés d'une campagne (M4, docs/cadrage-mots-cles.md MOT-1 à MOT-8)
//
// Une recherche réunit les mots-clés de l'entreprise, leurs volumes, et les
// range en sujets : un sujet est une page. Ici l'opérateur tranche — valider,
// écarter, fusionner — en voyant d'où vient chaque chiffre (R8). Un sujet déjà
// porté par une page du site est montré, avec sa preuve, et ne se décide pas.
//
// Une décision s'affiche tout de suite ; le serveur la confirme, ou elle est
// défaite et dite.
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, Search } from 'lucide-react'
import { useParams } from 'next/navigation'
import { Tabs } from '@/components/charts'
import { Button, EmptyState, Notice, PageHeader } from '@/components/ui'
import type { KeywordBoard, StoredKeyword, StoredSubject, SubjectDecision } from '@/lib/keywords/campaign-store'
import { isDecidable, MAX_MERGED_SUBJECTS, researchState, unansweredSearches, viewOf, type SubjectView } from '@/lib/keywords/labels'
import type { Campaign } from '@/lib/types'
import { DiscardedKeywords } from './DiscardedKeywords'
import { MergeDialog } from './MergeDialog'
import { PublishedSubjects } from './PublishedSubjects'
import { SubjectList } from './SubjectList'
import '../../strategy.css'
import './keywords.css'

type Board = KeywordBoard & { offerValidated: boolean }

/** A research moves by the hour, a build by the minute. */
const REFRESH_MS = 30_000

const VIEWS: ReadonlyArray<{ id: SubjectView; label: string; empty: string }> = [
  { id: 'proposed', label: 'À décider', empty: 'Aucun sujet n’attend de décision.' },
  { id: 'validated', label: 'Validés', empty: 'Aucun sujet validé pour l’instant.' },
  { id: 'published', label: 'Publiés', empty: 'Aucune page n’est encore en ligne depuis un sujet validé.' },
  { id: 'covered', label: 'Déjà traités', empty: 'Aucun sujet n’est déjà traité par une page du site.' },
  { id: 'discarded', label: 'Écartés', empty: 'Vous n’avez écarté aucun sujet.' },
]

async function readJsonOrThrow<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || `Erreur ${response.status}`)
  return data as T
}

const messageOf = (error: unknown) => (error instanceof TypeError ? 'Impossible de joindre le serveur.' : error instanceof Error ? error.message : 'Erreur inconnue.')

export default function CampaignKeywordsPage() {
  const { id } = useParams<{ id: string }>()
  const [campaign, setCampaign] = useState<Campaign | null>(null)
  const [board, setBoard] = useState<Board | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [launching, setLaunching] = useState(false)
  const [view, setView] = useState<SubjectView>('proposed')
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [merging, setMerging] = useState(false)

  const loadBoard = useCallback(async () => {
    setBoard(await readJsonOrThrow<Board>(await fetch(`/api/campaigns/${id}/keywords`)))
  }, [id])

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      const [{ campaign: found }] = await Promise.all([
        fetch(`/api/campaigns/${id}`).then((response) => readJsonOrThrow<{ campaign: Campaign }>(response)),
        loadBoard(),
      ])
      setCampaign(found)
    } catch (error) {
      setLoadError(messageOf(error))
    }
  }, [id, loadBoard])

  useEffect(() => {
    load()
  }, [load])

  const state = board ? researchState(board, new Date()) : null
  const unanswered = board ? unansweredSearches(board) : null
  const running = state?.running ?? false
  useEffect(() => {
    if (!running) return
    // A read that fails is tried again at the next tick: nothing to interrupt the operator for.
    const timer = setInterval(() => loadBoard().catch(() => {}), REFRESH_MS)
    return () => clearInterval(timer)
  }, [running, loadBoard])

  const ask = async (path: 'keywords' | 'keywords/retry') => {
    if (launching) return
    setLaunching(true)
    setActionError(null)
    try {
      await readJsonOrThrow(await fetch(`/api/campaigns/${id}/${path}`, { method: 'POST' }))
      await loadBoard()
    } catch (error) {
      setActionError(messageOf(error))
    } finally {
      setLaunching(false)
    }
  }

  const decide = async (ids: readonly string[], decision: SubjectDecision) => {
    if (!board || ids.length === 0) return
    const before = new Map(board.subjects.map((subject) => [subject.id, subject.status]))
    const setStatus = (statusOf: (subject: StoredSubject) => StoredSubject['status']) =>
      setBoard((current) => current && {
        ...current,
        subjects: current.subjects.map((subject) => (ids.includes(subject.id) ? { ...subject, status: statusOf(subject) } : subject)),
      })
    setActionError(null)
    setSelected(new Set())
    setStatus(() => decision)
    try {
      const { changed } = await readJsonOrThrow<{ changed: string[] }>(await fetch(`/api/campaigns/${id}/keywords`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, subjectIds: ids }),
      }))
      const refused = ids.length - changed.length
      if (refused === 0) return
      await loadBoard()
      setActionError(`${refused} sujet${refused > 1 ? 's n’ont' : ' n’a'} pas changé : une autre campagne du site retient déjà ce mot-clé, ou une page est déjà prévue.`)
    } catch (error) {
      setStatus((subject) => before.get(subject.id) ?? subject.status)
      setActionError(messageOf(error))
    }
  }

  const changeView = (next: string) => {
    setView(next as SubjectView)
    setSelected(new Set())
  }

  const keywordsOf = useMemo(() => {
    const bySubject = new Map<string, StoredKeyword[]>()
    for (const keyword of board?.keywords ?? []) {
      if (keyword.subject_id) bySubject.set(keyword.subject_id, [...(bySubject.get(keyword.subject_id) ?? []), keyword])
    }
    return bySubject
  }, [board?.keywords])

  const backHref = campaign?.site_id ? `/sites/${campaign.site_id}/mots-cles` : '/strategy'
  const subjects = board?.subjects ?? []
  const shown = subjects.filter((subject) => viewOf(subject) === view)
  const chosen = shown.filter((subject) => selected.has(subject.id))
  const locked = board?.research?.status === 'building'
  /** The searches already answered are read back: only the others are asked again. */
  const relaunch = board?.offerValidated ? { label: 'Relancer', onClick: () => ask('keywords') } : undefined
  const launchButton = (
    <Button variant={board?.research ? 'secondary' : 'primary'} icon={Search} loading={launching} disabled={!board?.offerValidated || running} onClick={() => ask('keywords')}>
      {board?.research ? 'Relancer la recherche' : 'Lancer la recherche'}
    </Button>
  )

  return (
    <div className="campaign-keywords">
      <PageHeader
        icon={Search}
        badge="Stratégie"
        title="Mots-clés"
        subtitle={campaign ? campaign.name : 'Lecture de la campagne…'}
        meta={campaign?.site ? <span>Site : {campaign.site.name}</span> : undefined}
        backHref={backHref}
        actions={board?.research ? launchButton : undefined}
      />

      {loadError && (
        <EmptyState
          variant="error"
          title="Mots-clés illisibles"
          description={loadError}
          action={{ label: 'Réessayer', onClick: load }}
          secondaryAction={{ label: 'Retour', href: backHref }}
        />
      )}

      {!loadError && !(board && campaign) && (
        <div className="glass-card loading-card">
          <Loader2 size={22} className="animate-spin" color="var(--ink-faint)" />
          <span className="meta">Chargement des mots-clés…</span>
        </div>
      )}

      {!loadError && board && campaign && (
        <div className="campaign-keywords__sections">
          {!board.offerValidated && (
            <Notice
              tone="warning"
              title="Validez d’abord la fiche offre"
              body="C’est elle qui dit quels mots-clés concernent l’entreprise, et lesquels écarter."
              action={{ label: 'Ouvrir la fiche', href: `/strategy/${id}/offre` }}
            />
          )}
          {state && (
            <Notice tone={state.tone} title={state.title} body={state.body ?? undefined} action={board.research?.status === 'failed' ? relaunch : undefined} />
          )}
          {unanswered && (
            <Notice tone="warning" title={unanswered.title} body={unanswered.body} action={{ label: 'Relancer', onClick: () => ask('keywords/retry') }} />
          )}
          {board.research?.status === 'built' && board.research.detail && (
            <Notice tone="warning" title="À savoir avant de lire la liste" body={board.research.detail} action={board.searches.failed > 0 ? relaunch : undefined} />
          )}
          {actionError && <Notice tone="critical" title="Action non effectuée" body={actionError} onDismiss={() => setActionError(null)} />}

          {!board.research && subjects.length === 0 && (
            <div className="glass-card campaign-keywords__start">
              <h2 className="card-title">Trouver ce que les clients cherchent</h2>
              <p className="meta">
                La recherche part des mots-clés de la campagne, des services de la fiche offre, des villes servies et de ce que
                Search Console montre déjà. Google Ads donne les volumes, puis les mots-clés sont rangés en sujets : un sujet, une page.
                Comptez un à deux jours.
              </p>
              <div>{launchButton}</div>
            </div>
          )}

          {(subjects.length > 0 || board.built) && (
            <>
              <p className="meta campaign-keywords__lede">
                Un sujet est une page. Validez ceux qui méritent la leur, écartez les autres, fusionnez ceux qui demandent la même
                page. Le calendrier écrit les sujets validés, du meilleur score au moins bon. Tant que la campagne est active,
                les volumes sont relus chaque mois ; vos choix restent.
              </p>
              <Tabs
                ariaLabel="Sujets par état"
                value={view}
                onChange={changeView}
                items={VIEWS.map(({ id: viewId, label }) => ({ id: viewId, label, count: subjects.filter((subject) => viewOf(subject) === viewId).length }))}
              >
                <SelectionBar
                  view={view}
                  chosen={chosen}
                  selectable={shown.filter(isDecidable)}
                  locked={locked}
                  onSelect={setSelected}
                  onDecide={decide}
                  onMerge={() => setMerging(true)}
                />
                {view === 'published' && shown.length > 0 && campaign.site_id && (
                  <PublishedSubjects campaignId={id} siteId={campaign.site_id} subjects={shown} />
                )}
                {view !== 'published' && shown.length > 0 && (
                  <SubjectList subjects={shown} all={subjects} keywordsOf={keywordsOf} selected={selected} onSelect={setSelected} onDecide={decide} siteUrl={campaign.site?.url ?? null} locked={locked} />
                )}
                {shown.length === 0 && <p className="meta campaign-keywords__empty">{VIEWS.find((item) => item.id === view)?.empty}</p>}
                {view === 'discarded' && <DiscardedKeywords key={board.built?.id} campaignId={id} counts={board.built?.summary.discarded ?? {}} />}
              </Tabs>
            </>
          )}
        </div>
      )}

      {merging && chosen.length > 1 && (
        <MergeDialog
          campaignId={id}
          subjects={chosen}
          onClose={() => setMerging(false)}
          onMerged={async () => {
            setMerging(false)
            setSelected(new Set())
            await loadBoard().catch((error) => setActionError(messageOf(error)))
          }}
        />
      )}
    </div>
  )
}

// ─── Les gestes sur plusieurs sujets ─────────────────────────────────────────

function SelectionBar({ view, chosen, selectable, locked, onSelect, onDecide, onMerge }: {
  view: SubjectView
  chosen: readonly StoredSubject[]
  selectable: readonly StoredSubject[]
  locked: boolean
  onSelect: (ids: ReadonlySet<string>) => void
  onDecide: (ids: readonly string[], decision: SubjectDecision) => void
  onMerge: () => void
}) {
  if (selectable.length === 0) return null
  const ids = chosen.map((subject) => subject.id)
  const none = ids.length === 0
  const tooMany = ids.length > MAX_MERGED_SUBJECTS
  return (
    <div className="toolbar subject-toolbar">
      <label className="check-label">
        <input
          type="checkbox"
          className="choice-box"
          checked={ids.length === selectable.length}
          disabled={locked}
          onChange={(event) => onSelect(new Set(event.target.checked ? selectable.map((subject) => subject.id) : []))}
        />
        <span>{none ? 'Tout sélectionner' : `${ids.length} sélectionné${ids.length > 1 ? 's' : ''}`}</span>
      </label>
      <span className="toolbar__spacer" />
      {view !== 'discarded' && (
        <>
          {tooMany && <span className="meta">Fusion : {MAX_MERGED_SUBJECTS} sujets au plus</span>}
          <Button variant="ghost" size="sm" disabled={locked || ids.length < 2 || tooMany} onClick={onMerge}>Fusionner</Button>
        </>
      )}
      {view !== 'proposed' && (
        <Button variant="ghost" size="sm" disabled={locked || none} onClick={() => onDecide(ids, 'proposed')}>Remettre à décider</Button>
      )}
      {view !== 'discarded' && (
        <Button variant="ghost" size="sm" disabled={locked || none} onClick={() => onDecide(ids, 'discarded')}>Écarter</Button>
      )}
      {view === 'proposed' && (
        <Button size="sm" disabled={locked || none} onClick={() => onDecide(ids, 'validated')}>Valider</Button>
      )}
    </div>
  )
}
