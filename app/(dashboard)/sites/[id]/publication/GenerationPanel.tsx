'use client'

// ─────────────────────────────────────────────────────────────────────────────
// La génération d'UN site — ce que le moteur a produit, y compris ses refus
// ─────────────────────────────────────────────────────────────────────────────
//
// Ce composant était la page /generate, qui ouvrait sur tous les sites et
// faisait choisir le site dans un sélecteur. Il vit maintenant dans l'onglet
// « Publication » de /sites/[id] (sous-onglet « Génération ») et reçoit
// `siteId` : le flux et les compteurs sont ceux de CE site.
//
// AUCUN LANCEMENT D'ICI (M5b) : une page part d'un sujet validé, à son jour du
// calendrier. Le lancement à la main écrivait une page sur un métier et une
// commune, sans que personne n'ait vérifié que ce sujet est cherché.
//
// This page used to read `GET /api/articles` (table `articles`, never written to
// by anything) and look for a `generations` key that response never carried, so
// it displayed an empty list whatever the engine had done. It now reads
// `GET /api/generate`, which serves `generations` — the table the whole pipeline
// actually writes.
//
// The refused pages are the point of the exercise: a page parked in `rejected`
// carries the quality gate's reasons in `error_message`, and until this page
// showed them there was no way, anywhere in the product, to find out why a page
// never shipped.

import { useCallback, useEffect, useState } from 'react'
import {
  Wand2,
  ExternalLink,
  Clock,
  CheckCircle,
  AlertCircle,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Send,
} from 'lucide-react'
import {
  Button,
  EmptyState,
  Notice,
  ReasonList,
  StatTile,
  StatusBadge,
  splitReasons,
  type NoticeTone,
} from '@/components/ui'
import { ConfirmModal, Tabs } from '@/components/charts'
import { REFUSAL_TITLES } from '@/lib/publishing/refusal-labels'
import type {
  FeedGeneration,
  GenerationCounts,
  GenerationFeedResponse,
} from '@/app/api/generate/feed-types'
import type { InventoryResponse, InventorySummary } from '@/app/api/sites/[id]/inventory/types'
// Un module PARTAGÉ, pas le composant privé de l'autre file : la file à publier
// rend la même ligne et la même preuve de doublon. Deux rendus divergeraient au
// premier correctif — et un refus sans son objet n'est pas un refus, c'est une
// énigme.
import {
  DuplicateEvidence,
  DuplicateFlag,
  RowHead,
  freshnessNotice,
  hasDuplicateEvidence,
  rowClass,
} from './queue-bits'
import { CoverageBadge, ResearchDisclosure } from './ResearchSheet'

const EMPTY_COUNTS: GenerationCounts = {
  pending: 0,
  generating: 0,
  generated: 0,
  publishing: 0,
  published: 0,
  failed: 0,
  rejected: 0,
  total: 0,
}

/** The filters a founder actually asks for, in the order the pipeline runs. */
const FILTERS = [
  { key: 'all', label: 'Tout', statuses: '' },
  { key: 'running', label: 'En cours', statuses: 'pending,generating' },
  { key: 'ready', label: 'Prêtes', statuses: 'generated' },
  { key: 'published', label: 'Publiées', statuses: 'published' },
  { key: 'refused', label: 'Refusées', statuses: 'rejected,failed' },
] as const

type FilterKey = (typeof FILTERS)[number]['key']

/** What each filter would show, from the tally of the whole scope. */
function countFor(key: FilterKey, counts: GenerationCounts): number {
  switch (key) {
    case 'running': return counts.pending + counts.generating
    case 'ready': return counts.generated
    case 'published': return counts.published
    case 'refused': return counts.rejected + counts.failed
    default: return counts.total
  }
}

export function GenerationPanel({ siteId }: { siteId: string }) {
  const [generations, setGenerations] = useState<FeedGeneration[]>([])
  const [counts, setCounts] = useState<GenerationCounts>(EMPTY_COUNTS)
  const [filter, setFilter] = useState<FilterKey>('all')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [inventory, setInventory] = useState<InventorySummary | null>(null)

  const load = useCallback(async () => {
    setLoadError(null)
    const params = new URLSearchParams({ site_id: siteId })
    const statuses = FILTERS.find((f) => f.key === filter)?.statuses
    if (statuses) params.set('status', statuses)

    try {
      const res = await fetch(`/api/generate?${params.toString()}`)
      const data: GenerationFeedResponse & { error?: string } = await res.json()
      if (!res.ok) throw new Error(data.error || 'Lecture impossible')

      setGenerations(data.generations ?? [])
      setCounts(data.counts ?? EMPTY_COUNTS)
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Erreur réseau')
    } finally {
      setLoading(false)
    }
  }, [siteId, filter])

  useEffect(() => {
    load()
  }, [load])

  // A generation takes minutes. Polling only while something is actually in
  // flight keeps the page live without hammering the database the rest of the
  // time.
  const inFlight = counts.generating + counts.publishing
  useEffect(() => {
    if (inFlight === 0) return
    const timer = setInterval(load, 15000)
    return () => clearInterval(timer)
  }, [inFlight, load])

  // Le régime de connaissance du site. Hors de `load()`
  // volontairement : celui-ci se rejoue à chaque filtre et toutes les quinze
  // secondes tant qu'une génération est en vol, alors que la fraîcheur d'un
  // inventaire se mesure en jours. `fields=paths` est le mode le plus léger de
  // la route ; seul `summary` est lu.
  //
  // Un échec de lecture laisse `null`, donc aucun bandeau : on ne décrit pas une
  // cécité qu'on n'a pas mesurée.
  useEffect(() => {
    let cancelled = false
    fetch(`/api/sites/${siteId}/inventory?fields=paths`)
      .then((res) => (res.ok ? (res.json() as Promise<InventoryResponse>) : null))
      .then((data) => {
        if (!cancelled) setInventory(data?.summary ?? null)
      })
      .catch(() => {
        if (!cancelled) setInventory(null)
      })

    return () => {
      cancelled = true
    }
  }, [siteId])

  const freshness = freshnessNotice(inventory)

  return (
    <div>
      {/* Scope */}
      <div className="toolbar">
        <Tabs
          items={FILTERS.map((f) => ({ id: f.key, label: f.label, count: countFor(f.key, counts) }))}
          value={filter}
          onChange={(id) => setFilter(id as FilterKey)}
          variant="segmented"
          ariaLabel="Filtrer par état"
        />

        <span className="toolbar__spacer" />

        <button type="button" className="btn-ghost" onClick={load} disabled={loading}>
          <RefreshCw size={14} className={inFlight > 0 ? 'animate-spin' : undefined} />
          Actualiser
        </button>
      </div>

      {/* Counts — the whole scope, not the filtered page */}
      <div className="kpi-row publication-kpis">
        <StatTile label="En attente" value={counts.pending} icon={Clock} />
        <StatTile label="En cours" value={counts.generating} icon={Loader2} />
        <StatTile label="Prêtes à publier" value={counts.generated} icon={CheckCircle} />
        <StatTile label="Publiées" value={counts.published} icon={Send} />
        <StatTile label="Refusées" value={counts.rejected} icon={ShieldAlert} />
        <StatTile label="Échecs" value={counts.failed} icon={AlertCircle} />
      </div>

      {/*
        Ce que le moteur ne voit pas de ce site. Il AVERTIT, rien de plus : le
        moteur ne refuse pas de produire sur un site qu'il n'a pas vu — il vérifie
        chaque adresse directement sur le site avant d'écrire.
      */}
      {freshness && (
        <Notice
          tone={freshness.tone}
          title={freshness.title}
          body={freshness.body}
          action={{ label: 'Voir les pages connues', href: `/sites/${siteId}/pages` }}
        />
      )}

      {/* Feed */}
      <div className="panel">
        <div className="panel__header">
          <h2 className="card-title">Générations</h2>
          <span className="meta">{generations.length} affichée(s) sur {counts.total}</span>
        </div>

        {loadError ? (
          <div className="panel__body">
            <EmptyState bare variant="error" description={loadError} action={{ label: 'Réessayer', onClick: load }} />
          </div>
        ) : loading ? (
          <div className="panel__body publication-loading">
            <Loader2 size={22} className="animate-spin" color="var(--ink-faint)" />
          </div>
        ) : generations.length === 0 ? (
          <div className="panel__body">
            <EmptyState
              bare
              variant={counts.total > 0 ? 'no-results' : 'no-data'}
              icon={Wand2}
              title={counts.total > 0 ? 'Aucun résultat' : 'Aucune génération'}
              description={
                counts.total > 0
                  ? 'Rien ne correspond à ce filtre. Élargissez la sélection ci-dessus.'
                  : 'Chaque page s’écrit à son jour du calendrier, à partir d’un sujet que vous avez validé.'
              }
              action={
                counts.total > 0 ? undefined : { label: 'Voir le calendrier', href: `/sites/${siteId}/calendrier` }
              }
            />
          </div>
        ) : (
          <div className="panel__body--flush">
            {generations.map((g, index) => (
              <GenerationRow
                key={g.id}
                generation={g}
                last={index === generations.length - 1}
                onChanged={load}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Row ─────────────────────────────────────────────────────────────────────

function GenerationRow({
  generation: g,
  last,
  onChanged,
}: {
  generation: FeedGeneration
  last: boolean
  /** Relit le flux : une issue de refus change le statut de la ligne. */
  onChanged: () => void
}) {
  const reasons = splitReasons(g.error_message)

  // LE STATUT, PAS `refusal_kind`, dit si la page a été refusée.
  //
  // `persistDuplicateVerdict` (lib/pipeline/repository.ts) pose
  // `refusal_kind = 'duplicat'` dès que les preuves BLOQUERAIENT — y compris en
  // mode observation, sur une page qui part quand même. Brancher le titre de
  // refus et les actions de reprise sur cette seule colonne, comme le faisait
  // cette ligne, annoncerait « Publication refusée » et proposerait « Réessayer »
  // sur une page en ligne : exactement le mensonge que la période d'observation
  // doit éviter.
  const refused = g.status === 'rejected' || g.status === 'failed'
  const verdict = g.duplicate_verdict

  return (
    <div className={rowClass(last, (refused && reasons.length > 0) || hasDuplicateEvidence(verdict) || g.research !== null)}>
      <div className="queue-row__line">
        <RowHead generation={g} extra={new Date(g.created_at).toLocaleDateString('fr-FR')} />

        <StatusBadge status={g.status} />
        <DuplicateFlag verdict={verdict} />
        <CoverageBadge research={g.research} />

        {/*
          "Published" covered four different states and showed one badge. A page
          committed to a branch nobody deploys and a page a visitor can read were
          indistinguishable here — which is how five commits sat unpublished for
          days without anyone noticing.
        */}
        {g.status === 'published' && g.publish_live === false && (
          <span className="badge badge-warning" title={(g.publish_notes ?? []).join('\n')}>
            pas en ligne
          </span>
        )}

        {g.published_url && (
          <a
            href={g.published_url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-icon"
            title="Voir la page en ligne"
          >
            <ExternalLink size={15} />
          </a>
        )}
      </div>

      {/*
        Notes are things the connector needed to say and which are not errors:
        structured data stripped by WordPress, no SEO plugin installed, a page
        published as a bare article. They used to exist only in a log line.
      */}
      {(g.publish_notes?.length ?? 0) > 0 && (
        // `tone="info"`: these are notes, not refusals. The local copy this
        // replaces painted the heading in --status-critical-text with a
        // ShieldAlert whatever the case, so a stripped JSON-LD block read as a
        // quality failure.
        <ReasonList title="À savoir sur cette publication" reasons={g.publish_notes ?? []} tone="info" />
      )}

      {refused && reasons.length > 0 && (
        <ReasonList
          title={
            // Le vocabulaire du refus est traduit dans lib/publishing, une seule
            // fois. La table locale qui vivait ici était typée
            // `Record<string, string>` et ne connaissait pas 'duplicat' : elle
            // aurait rendu `undefined` en guise de titre sur le motif que ce lot
            // ajoute.
            g.refusal_kind
              ? REFUSAL_TITLES[g.refusal_kind]
              : g.status === 'rejected'
                ? 'Refusée par le contrôle qualité'
                : 'Échec'
          }
          reasons={reasons}
        />
      )}

      {/*
        CONTRE QUOI cette page a été pesée. Rendu sur toutes les lignes, refusées
        comme publiées : en mode observation le verdict tombe sur des pages qui
        SONT parties, et c'est précisément ce volume que le propriétaire doit
        pouvoir mesurer avant qu'une barrière ne se ferme dessus.
      */}
      {hasDuplicateEvidence(verdict) && <DuplicateEvidence verdict={verdict} />}

      {/* Ce que la page avait sous les yeux en s'écrivant, et ce qu'elle en a
          fait : lu ici, pas dans un journal du serveur (SERP-7). */}
      <ResearchDisclosure generationId={g.id} research={g.research} />

      {/*
        A refusal is a decision waiting on a human, not an accident waiting on a
        retry. It lands in `failed`, which no job reads and which the publication
        screen does not list — so a slug collision parked a finished page for
        good, with nowhere in the product to act on it.
      */}
      {refused && g.refusal_kind && <RefusalActions generation={g} onChanged={onChanged} />}
    </div>
  )
}

// ─── Les issues d'un refus ───────────────────────────────────────────────────
//
// UN REFUS DE DOUBLON N'A AUCUNE ISSUE DESTRUCTRICE, et c'est la règle qui
// gouverne tout ce bloc. `force: true` écraserait une page du propriétaire —
// possiblement une page qui ranke — en réponse à un simple avertissement de
// ressemblance ; l'offrir ici reviendrait à faire du pire résultat possible la
// sortie la plus rapide. Il reste conditionné à 'occupe', où l'adresse en cause
// est celle que le moteur avait lui-même réservée, et il passe désormais par une
// confirmation qui NOMME ce qui sera remplacé.
//
// PLUS DE « BASCULER EN MISE À JOUR ». Le propriétaire ne veut pas que le
// moteur mette à jour ses pages existantes (17/10/2026) : la bascule qui
// transformait un refus en demande de mise à jour a été retirée de l'écran.

interface RefusalFeedback {
  tone: NoticeTone
  title: string
  body: string
  action?: { label: string; href: string }
}

/**
 * L'adresse qu'un refus 'occupe' désigne — jamais une adresse devinée : celle
 * que le slug réservé par cette génération occupe déjà. Elle nomme ce que
 * « Écraser » remplacerait, dans le titre de la confirmation.
 */
function occupiedPath(g: FeedGeneration): string {
  if (g.refusal_kind !== 'occupe' || !g.slug) return ''
  return g.slug.startsWith('/') ? g.slug : `/${g.slug}`
}

/**
 * Les sorties d'un refus de destination, la destructrice EN DERNIER.
 *
 * « Écraser la page existante » → POST /api/publish/generation { force }. Seule
 * action irréversible de l'écran : en `ghost`, en dernier, derrière une
 * ConfirmModal 'danger' dont le libellé répète le verbe.
 *
 * Un doublon n'a aucun bouton : republier le même texte au même endroit ne le
 * dissout pas, et réécrire la page sur la même commune refaisait la même page
 * pour le même prix. Le chemin est un autre sujet.
 */
function RefusalActions({ generation: g, onChanged }: { generation: FeedGeneration; onChanged: () => void }) {
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<RefusalFeedback | null>(null)
  const [dialog, setDialog] = useState<'overwrite' | null>(null)

  const chosenPath = occupiedPath(g)

  const send = async (url: string, body: Record<string, unknown>): Promise<Record<string, unknown> | null> => {
    setBusy(true)
    setFeedback(null)
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
      if (!res.ok) {
        setFeedback({
          tone: 'critical',
          title: 'Action impossible',
          body: typeof data.error === 'string' ? data.error : `Le serveur a répondu ${res.status}.`,
        })
        return null
      }
      return data
    } catch {
      setFeedback({ tone: 'critical', title: 'Action impossible', body: 'Impossible de joindre le serveur.' })
      return null
    } finally {
      setBusy(false)
      setDialog(null)
    }
  }

  const republish = async (force: boolean) => {
    const data = await send('/api/publish/generation', { generationId: g.id, force })
    if (!data) return
    setFeedback({
      tone: 'good',
      title: 'Page publiée',
      body: typeof data.pageUrl === 'string' ? data.pageUrl : 'La publication est passée, sans URL rapportée.',
    })
    onChanged()
  }

  if (g.refusal_kind === 'duplicat') {
    return (
      <div className="inset refusal-actions">
        <p className="meta">
          Le moteur ne supprime, ne fusionne, ne redirige ni ne met à jour aucune page existante. Pour écrire une
          autre page, choisissez un autre sujet dans « Mots-clés », depuis la stratégie du site.
        </p>
      </div>
    )
  }

  return (
    <div className="inset refusal-actions">
      <div className="refusal-actions__buttons">
        <Button variant="secondary" disabled={busy} onClick={() => republish(false)}>
          Réessayer
        </Button>

        {/* La seule action irréversible de l'écran : jamais principale, jamais
            en premier dans l'ordre de lecture. */}
        {g.refusal_kind === 'occupe' && (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => setDialog('overwrite')}
            title="Remplace le contenu actuel de la page. Le moteur n’en garde aucune copie."
          >
            Écraser la page existante
          </Button>
        )}
      </div>

      {feedback && (
        <Notice
          inline
          tone={feedback.tone}
          title={feedback.title}
          body={feedback.body}
          action={feedback.action}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {dialog === 'overwrite' && (
        <ConfirmModal
          tone="danger"
          onClose={() => setDialog(null)}
          onConfirm={() => republish(true)}
          busy={busy}
          title={`Écraser ${chosenPath || 'la page existante'} ?`}
          body="Cette adresse est occupée par une page que le moteur n’a pas écrite. La remplacer efface son contenu actuel, et le moteur n’en garde aucune copie. Si cette page vous appartient et qu’elle est positionnée, laissez-la en place."
          confirmLabel="Écraser la page"
          cancelLabel="Annuler"
        />
      )}
    </div>
  )
}
