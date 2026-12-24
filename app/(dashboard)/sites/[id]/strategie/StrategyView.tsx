'use client'

// ─────────────────────────────────────────────────────────────────────────────
// Stratégie d'UN site — ses campagnes, et le plan de cycle qu'on décide de lancer
//
// Ce composant était la page /strategy : une liste de TOUTES les campagnes, et
// le plan s'ouvrait dans une modale. Il vit maintenant dans l'onglet
// « Stratégie » de /sites/[id] et ne montre que les campagnes de ce site, avec
// leur plan de cycle rendu À PLAT dans l'onglet : le plan est ce qu'on vient
// relire ici, le cacher derrière un bouton « Voir le plan » faisait un clic de
// trop sur la seule chose que l'onglet sert à montrer.
//
// LOOKING AT A PLAN NEVER BUILDS ONE. The button used to call POST, which writes
// another plan — then confirming it replaces the campaign's planned slots.
// Reading goes through GET /api/campaigns/:id/plan, which changes nothing; a
// draft can be confirmed straight from that read.
//
// UN PLAN PART DES SUJETS VALIDÉS (M5b). L'onglet montre donc la file : combien
// de sujets attendent leur page et, quand il n'y en a plus, où en choisir. Une
// file vide ne se remplit jamais d'un sujet inventé.
//
// UN PLAN D'AVANT LES SUJETS se replie sous « Ancienne méthode » : ses pages, que
// personne n'a choisies, ne doivent pas passer pour ce que l'onglet propose.
//
// UNE CAMPAGNE EN PAUSE LE DIT. Le planificateur ignore ses créneaux
// (listDueEditorialSlots) : un « cycle en cours » y serait faux.
//
// PLUS DE MISES À JOUR. Le moteur ne planifie plus la mise à jour de pages
// existantes. Un ANCIEN plan relu depuis la base peut encore en porter : elles
// restent affichées, marquées « ne sera pas produite » (components/PlanBriefList),
// et aucun texte de cet onglet ne présente plus la mise à jour comme une option.
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, CheckCircle2, ChevronRight, Loader2, Pencil, Plus, RefreshCw, Search, Target, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { Button, EmptyState, Notice, StatusBadge, formatMetric } from '@/components/ui'
import { PlanBriefList, type AddressVerdict } from '@/components/PlanBriefList'
import { DeleteCampaignDialog } from '@/app/(dashboard)/strategy/DeleteCampaignDialog'
import {
  type Campaign,
  type CyclePlan,
  type PlanItemAction,
  type PlanPreviewItem,
  type SlugResolutionDto,
} from '@/lib/types'
import type { QueueCounts } from '@/lib/keywords/campaign-store'
import { plansUnchosenPage } from '@/lib/planning/old-plan'
import { publicationModeOf, rhythmLabel } from '../campaign-summary'
import { formatDayLong } from '@/lib/dates'
import type { OfferProfileDto } from '@/src/core/domain/offer/profile'
import { isNationalCampaign, targetCommunes } from '@/lib/geo/scope'
import { SerpStatusLine } from './SerpStatusLine'
import '@/app/(dashboard)/strategy/strategy.css'

const CYCLE_DURATIONS = [7, 14, 21, 30]

const PLAN_STATUS_LABELS: Record<string, { label: string; badge: string }> = {
  draft: { label: 'Plan à confirmer', badge: 'badge badge-warning' },
  confirmed: { label: 'Cycle confirmé', badge: 'badge badge-info' },
  executing: { label: 'Cycle en cours', badge: 'badge badge-success' },
  completed: { label: 'Cycle terminé', badge: 'badge badge-muted' },
  cancelled: { label: 'Plan annulé', badge: 'badge badge-muted' },
}

/**
 * Label for the planning button while it runs.
 *
 * Derived from elapsed time rather than from real server progress: the route
 * answers once, at the end. The site is read first, then the briefs are written.
 */
function planPhase(seconds: number): string {
  return seconds < 8 ? 'Lecture du site et des sujets' : 'Rédaction des briefs'
}

const plural = (count: number) => (count > 1 ? 's' : '')

/** Un cycle fini reste « en cours » en base tant que le suivant n'a pas de plan (PLAN-4). */
function isOver(plan: CyclePlan): boolean {
  return plan.status === 'executing' && Boolean(plan.cycle_ends_at) && Date.parse(plan.cycle_ends_at as string) <= Date.now()
}

/** Ce que devient la production, sous le titre du plan. */
function cycleNote(plan: CyclePlan, campaign: Campaign, queue: QueueCounts | undefined, old: boolean): string {
  if (!campaign.is_active) return 'Campagne en pause : aucune nouvelle page ne sera écrite, même celles que ce plan prévoit.'
  if (isOver(plan)) {
    if (!campaign.cycle_auto_renew) return 'Ce cycle est terminé. Le suivant ne démarre que si vous écrivez un nouveau plan.'
    return queue && queue.validated > 0
      ? 'Ce cycle est terminé. Le suivant s’écrit tout seul, dans le quart d’heure.'
      : 'Ce cycle est terminé. Le suivant commencera dès qu’un sujet sera validé.'
  }
  const running = plan.status === 'executing' || plan.status === 'confirmed'
  if (old) {
    return running
      ? `Ce plan date d’avant le choix des sujets. Ses pages sortent encore${plan.cycle_ends_at ? ` jusqu’au ${formatDayLong(plan.cycle_ends_at)}` : ''}, ou jusqu’à ce que vous lanciez un nouveau plan.`
      : 'Ce plan date d’avant le choix des sujets : il ne se lance plus. Écrivez-en un nouveau.'
  }
  return running
    ? 'Ce cycle tourne déjà : génération et publication sont automatiques jusqu’à sa date de fin.'
    : 'Confirmer remplace les créneaux encore planifiés de cette campagne. Les pages déjà générées ou publiées ne bougent pas.'
}

// ─── Vue ─────────────────────────────────────────────────────────────────────

export function StrategyView({ siteId, defaultScheduleTime }: { siteId: string; defaultScheduleTime: string }) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [plans, setPlans] = useState<Record<string, CyclePlan | null>>({})
  /** La fiche offre de chaque campagne (M1) : absente de la carte tant qu'elle n'est pas lue. */
  const [offers, setOffers] = useState<Record<string, OfferProfileDto | null>>({})
  /** Les sujets qui attendent, par campagne : absente de la carte tant qu'elle n'est pas lue. */
  const [queues, setQueues] = useState<Record<string, QueueCounts>>({})
  /** Combien de jours le calendrier avait, pour un plan qu'on vient d'écrire : la base ne le garde pas. */
  const [plannedDays, setPlannedDays] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // `calendar` est optionnel : la bannière « Cycle lancé » garde son lien vers
  // le calendrier, et une suppression réussie n'en a pas besoin — il n'y a plus
  // rien à y voir pour cette campagne.
  const [notice, setNotice] = useState<{ tone: 'good' | 'critical'; message: string; title?: string; calendar?: boolean } | null>(null)

  const [planning, setPlanning] = useState<string | null>(null)
  const [elapsed, setElapsed] = useState(0)
  /** La campagne dont la suppression attend confirmation. */
  const [deleting, setDeleting] = useState<Campaign | null>(null)

  const calendarHref = `/sites/${siteId}/calendrier`

  /** Read-only: never creates a plan, never touches the calendar. */
  const loadPlan = useCallback(async (campaignId: string): Promise<CyclePlan | null> => {
    const res = await fetch(`/api/campaigns/${campaignId}/plan`)
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`)
    const plan = (data.plan ?? null) as CyclePlan | null
    setPlans((prev) => ({ ...prev, [campaignId]: plan }))
    if (data.queue) setQueues((prev) => ({ ...prev, [campaignId]: data.queue as QueueCounts }))
    return plan
  }, [])

  const loadOffer = useCallback(async (campaignId: string): Promise<void> => {
    const res = await fetch(`/api/campaigns/${campaignId}/offer`)
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`)
    setOffers((prev) => ({ ...prev, [campaignId]: (data.offer ?? null) as OfferProfileDto | null }))
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/campaigns')
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`)

      // La route rend toutes les campagnes ; l'onglet ne garde que celles du
      // site. Filtrer ici plutôt qu'ajouter un paramètre à la route : la liste
      // est courte, et le même appel sert déjà le formulaire de création.
      const all: Campaign[] = Array.isArray(data.campaigns) ? data.campaigns : []
      const list = all.filter((campaign) => campaign.site_id === siteId)
      setCampaigns(list)
      setLoading(false)

      // Plans are read after the list is on screen: one slow read must not
      // hold the whole view back.
      await Promise.all(list.flatMap((campaign) => [
        loadPlan(campaign.id).catch(() => null),
        loadOffer(campaign.id).catch(() => null),
      ]))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inconnue')
      setLoading(false)
    }
  }, [loadOffer, loadPlan, siteId])

  useEffect(() => {
    load()
  }, [load])

  // ── Actions ──
  const generatePlan = async (campaign: Campaign, days?: number) => {
    const cycleDays = days ?? campaign.cycle_duration_days ?? 14
    setPlanning(campaign.id)
    setElapsed(0)
    setNotice(null)

    // Writing the briefs takes up to a minute: a silent wait reads as a freeze.
    const startedAt = Date.now()
    const ticker = setInterval(() => setElapsed(Math.round((Date.now() - startedAt) / 1000)), 1000)

    try {
      const res = await fetch(`/api/campaigns/${campaign.id}/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cycle_duration_days: cycleDays }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.plan) {
        setNotice({ tone: 'critical', message: data.error || `Plan impossible (erreur ${res.status})` })
        return
      }

      const plan = data.plan as CyclePlan
      setPlans((prev) => ({ ...prev, [campaign.id]: plan }))
      setPlannedDays((prev) => ({ ...prev, [plan.id]: Number(data.days) || 0 }))
    } catch {
      setNotice({ tone: 'critical', message: 'Erreur réseau pendant la planification' })
    } finally {
      clearInterval(ticker)
      setPlanning(null)
    }
  }

  const confirmPlan = async (campaign: Campaign, plan: CyclePlan) => {
    try {
      const res = await fetch(`/api/campaigns/${campaign.id}/plan`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'confirm', plan_id: plan.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setNotice({ tone: 'critical', message: data.error || 'Confirmation impossible' })
        return
      }
      // Relu : un sujet pris ailleurs entre-temps a quitté le plan au lancement.
      const started = (await loadPlan(campaign.id).catch(() => null)) ?? plan
      const pages = groupByAction(Array.isArray(started.plan_data) ? started.plan_data : []).create.length
      setNotice({
        tone: 'good',
        title: 'Cycle lancé',
        calendar: true,
        message: `Cycle lancé : ${pages} page${plural(pages)} sur ${plan.cycle_duration_days} jours.`,
      })
    } catch {
      setNotice({ tone: 'critical', message: 'Erreur réseau pendant la confirmation' })
    }
  }

  return (
    <div>
      {notice && (
        <Notice
          tone={notice.tone}
          title={notice.title ?? (notice.tone === 'good' ? 'Terminé' : 'Action impossible')}
          body={notice.message}
          onDismiss={() => setNotice(null)}
          action={notice.calendar ? { label: 'Voir le calendrier', href: calendarHref } : undefined}
        />
      )}

      {loading && <LoadingPanel label="Chargement des campagnes…" />}

      {!loading && error && (
        <EmptyState
          variant="error"
          title="Campagnes indisponibles"
          description={error}
          action={{ label: 'Réessayer', onClick: () => load() }}
        />
      )}

      {!loading && !error && campaigns.length === 0 && (
        <EmptyState
          icon={Target}
          variant="no-data"
          title="Aucune stratégie pour ce site"
          description="Une stratégie dit ce que l’entreprise vend, où et à quel rythme. Vous choisissez ensuite les sujets que ses clients cherchent, et le calendrier en part."
          action={{ label: 'Créer une stratégie', href: `/strategy/new?site=${siteId}`, icon: Plus }}
        />
      )}

      {!loading && !error && campaigns.length > 0 && (
        <div className="strategy-campaigns">
          {campaigns.map((campaign) => (
            <CampaignPanel
              key={campaign.id}
              campaign={campaign}
              plan={plans[campaign.id]}
              offer={offers[campaign.id]}
              queue={queues[campaign.id]}
              plannedDays={plannedDays[plans[campaign.id]?.id ?? '']}
              defaultScheduleTime={defaultScheduleTime}
              calendarHref={calendarHref}
              planning={planning === campaign.id}
              busy={planning !== null}
              elapsed={elapsed}
              onGenerate={(days) => generatePlan(campaign, days)}
              onConfirm={(plan) => confirmPlan(campaign, plan)}
              onDelete={() => setDeleting(campaign)}
            />
          ))}
        </div>
      )}

      {deleting && (
        <DeleteCampaignDialog
          campaign={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={async () => {
            const name = deleting.name
            setDeleting(null)
            setNotice({ tone: 'good', title: 'Campagne supprimée', message: `« ${name} » a été supprimée. Les pages déjà générées sont conservées.` })
            // Relecture complète plutôt qu'un filtre local : c'est la base qui
            // dit ce qui reste, et la liste doit le refléter telle quelle.
            await load()
          }}
        />
      )}
    </div>
  )
}

// ─── Une campagne ────────────────────────────────────────────────────────────

function CampaignPanel({
  campaign, plan, offer, queue, plannedDays, defaultScheduleTime, calendarHref, planning, busy, elapsed, onGenerate, onConfirm, onDelete,
}: {
  campaign: Campaign
  plan: CyclePlan | null | undefined
  /** `undefined` tant qu'elle n'est pas lue, `null` quand la campagne n'en a pas. */
  offer: OfferProfileDto | null | undefined
  queue: QueueCounts | undefined
  plannedDays: number | undefined
  defaultScheduleTime: string
  calendarHref: string
  planning: boolean
  /** Une planification tourne, sur cette campagne ou une autre. */
  busy: boolean
  elapsed: number
  onGenerate: (days?: number) => void
  onConfirm: (plan: CyclePlan) => Promise<void>
  onDelete: () => void
}) {
  const headingId = `campaign-${campaign.id}`

  return (
    <section className="panel" aria-labelledby={headingId}>
      <div className="panel__header campaign-panel__header">
        <div className="campaign-panel__title">
          <h3 id={headingId} className="card-title">{campaign.name}</h3>
          <StatusBadge status={campaign.is_active ? 'active' : 'inactive'} label={campaign.is_active ? 'Active' : 'En pause'} />
        </div>

        {/* Les actions de cycle de vie. Le nom de la campagne est répété dans
            l'étiquette accessible : une liste de « Supprimer » identiques ne dit
            pas lequel est lequel. « Supprimer » reste un bouton gris ici — le
            rouge est réservé au bouton qui confirme, dans le dialogue. */}
        <div className="campaign-panel__actions">
          <Button
            variant="secondary"
            icon={Search}
            href={`/strategy/${campaign.id}/mots-cles`}
            ariaLabel={`Mots-clés de la campagne ${campaign.name}`}
          >
            Mots-clés
          </Button>
          <Button
            variant="ghost"
            icon={Pencil}
            href={`/strategy/${campaign.id}/edit`}
            title={`Modifier « ${campaign.name} »`}
            ariaLabel={`Modifier la campagne ${campaign.name}`}
          >
            Modifier la campagne
          </Button>
          <Button
            variant="ghost"
            icon={Trash2}
            onClick={onDelete}
            disabled={planning}
            title={`Supprimer « ${campaign.name} »`}
            ariaLabel={`Supprimer la campagne ${campaign.name}`}
          >
            Supprimer
          </Button>
        </div>
      </div>

      <div className="panel__body">
        <dl className="hub-facts">
          <div><dt>Activité</dt><dd>{campaign.business_type || '—'}</dd></div>
          {offer !== undefined && (
            <div>
              <dt>Fiche offre</dt>
              <dd>
                <OfferSummary offer={offer} />
                {' · '}
                <Link href={`/strategy/${campaign.id}/offre`} className="btn-link">
                  {offer ? 'Modifier la fiche' : 'Remplir la fiche'}
                </Link>
              </dd>
            </div>
          )}
          <div>
            <dt>Mots-clés de départ</dt>
            <dd>{campaign.keywords?.length ? campaign.keywords.join(', ') : '—'}</dd>
          </div>
          {/* What the planner will actually use (lib/geo/scope.ts): « tous » is no
              town. */}
          <div><dt>Zone</dt><dd>{isNationalCampaign(campaign) ? 'Nationale — toute la France' : targetCommunes(campaign.communes).join(', ')}</dd></div>
          <div>
            <dt>Rythme</dt>
            <dd>
              {rhythmLabel(campaign, defaultScheduleTime)}
              {' · '}
              <span className="chip">{campaign.ai_model}</span>
            </dd>
          </div>
          <div>
            <dt>Publication</dt>
            <dd>{campaign.site ? publicationModeOf(campaign.site, campaign) : campaign.auto_publish ? 'automatique' : 'manuelle, après relecture'}</dd>
          </div>
        </dl>
      </div>

      <PlanSection
        campaign={campaign}
        plan={plan}
        queue={queue}
        plannedDays={plannedDays}
        calendarHref={calendarHref}
        planning={planning}
        busy={busy}
        elapsed={elapsed}
        onGenerate={onGenerate}
        onConfirm={onConfirm}
      />
    </section>
  )
}

/** Ce que la génération sait de l'offre, en une ligne. */
function OfferSummary({ offer }: { offer: OfferProfileDto | null }) {
  if (!offer) return <>aucune — le rédacteur ne connaît que le nom et l’activité</>
  if (!offer.validatedAt) return <>brouillon, pas encore utilisé par la génération</>
  const count = offer.fields.services.length
  return <>validée le {formatDayLong(offer.validatedAt)}, {count} service{count > 1 ? 's' : ''}</>
}

// ─── Le plan du cycle, à plat ────────────────────────────────────────────────

function PlanSection({
  campaign, plan, queue, plannedDays, calendarHref, planning, busy, elapsed, onGenerate, onConfirm,
}: {
  campaign: Campaign
  plan: CyclePlan | null | undefined
  queue: QueueCounts | undefined
  plannedDays: number | undefined
  calendarHref: string
  planning: boolean
  busy: boolean
  elapsed: number
  onGenerate: (days?: number) => void
  onConfirm: (plan: CyclePlan) => Promise<void>
}) {
  const planningLabel = `${planPhase(elapsed)} — ${elapsed}s`

  if (plan === undefined) {
    return (
      <div className="strategy-plan">
        <p className="meta">Lecture du plan en cours…</p>
      </div>
    )
  }

  if (plan === null) {
    return (
      <div className="strategy-plan">
        <div className="strategy-plan__head">
          <div className="strategy-plan__text">
            <h4 className="strategy-plan__title">Plan du cycle</h4>
            <p className="meta">
              Aucun plan enregistré — cette campagne n’a jamais été planifiée. Rien ne sera produit avant.
            </p>
          </div>
          <Button icon={CalendarDays} loading={planning} disabled={busy && !planning} onClick={() => onGenerate()}>
            {planning ? planningLabel : 'Planifier un cycle'}
          </Button>
        </div>
        <QueueState queue={queue} campaignId={campaign.id} />
      </div>
    )
  }

  return (
    <PlanBody
      key={plan.id}
      campaign={campaign}
      plan={plan}
      queue={queue}
      plannedDays={plannedDays}
      calendarHref={calendarHref}
      planning={planning}
      busy={busy}
      planningLabel={planningLabel}
      onGenerate={onGenerate}
      onConfirm={onConfirm}
    />
  )
}

/**
 * Le corps d'un plan. Monté sous la clé du plan : un plan régénéré repart de
 * son premier brief et de sa propre durée, au lieu d'hériter de la sélection
 * du plan qu'il remplace.
 */
function PlanBody({
  campaign, plan, queue, plannedDays, calendarHref, planning, busy, planningLabel, onGenerate, onConfirm,
}: {
  campaign: Campaign
  plan: CyclePlan
  queue: QueueCounts | undefined
  plannedDays: number | undefined
  calendarHref: string
  planning: boolean
  busy: boolean
  planningLabel: string
  onGenerate: (days?: number) => void
  onConfirm: (plan: CyclePlan) => Promise<void>
}) {
  const items = useMemo(() => (Array.isArray(plan.plan_data) ? plan.plan_data : []), [plan])
  const [days, setDays] = useState(plan.cycle_duration_days || campaign.cycle_duration_days || 14)
  const [confirming, setConfirming] = useState(false)
  /** Le brief ouvert dans le panneau ; le premier d'emblée, pour que le panneau
   *  montre tout de suite ce que l'onglet sert à relire. */
  const [selectedId, setSelectedId] = useState<string | null>(items[0]?.id ?? null)

  const words = useMemo(() => items.reduce((sum, item) => sum + (item.estimated_word_count || 0), 0), [items])

  // CE QUE CE PLAN FAIT À L'EXISTANT, vu AVANT le premier jeton. Un plan relu
  // depuis une base antérieure aux verdicts ne porte pas `action` : ses briefs
  // tombent tous dans « nouvelles pages » et aucun verdict n'est inventé.
  const groups = useMemo(() => groupByAction(items), [items])
  const hasVerdicts = useMemo(() => items.some((item) => item.action !== undefined), [items])

  const old = plansUnchosenPage(items)
  const running = plan.status === 'executing' || plan.status === 'confirmed'
  const paused = !campaign.is_active && running && !isOver(plan)
  const status = paused
    ? { label: 'En pause', badge: 'badge badge-muted' }
    : old && plan.status === 'draft'
    ? { label: 'Plan à réécrire', badge: 'badge badge-warning' }
    : PLAN_STATUS_LABELS[isOver(plan) ? 'completed' : plan.status] ?? { label: plan.status, badge: 'badge badge-muted' }
  // The server refuses to start an old plan: no button for it.
  const confirmable = plan.status === 'draft' && !old
  const emptyDays = Math.max(0, (plannedDays ?? 0) - groups.create.length)

  const briefs = (
    <>
      <PlanLede groups={groups} hasVerdicts={hasVerdicts} paused={!campaign.is_active} />

      {/* UNE SEULE LISTE, datée, où chaque ligne porte son verdict — nouvelle
          page ou sujet écarté. Les comptes vivent dans la ligne de résumé, et ce
          que les absences disent d'utile vit dans `PlanLede`. */}
      <PlanBriefList
        items={items}
        selectedId={selectedId}
        onSelect={setSelectedId}
        verdictFor={storedAddressVerdict}
      />
    </>
  )

  return (
    <div className="strategy-plan">
      <div className="strategy-plan__head">
        <div className="strategy-plan__text">
          <h4 className="strategy-plan__title">
            Plan du cycle {plan.cycle_number} <span className={status.badge}>{status.label}</span>
          </h4>
          <p className="meta">
            {hasVerdicts ? (
              <>
                <span className="num">{groups.create.length}</span> nouvelle{groups.create.length > 1 ? 's' : ''} page
                {groups.create.length > 1 ? 's' : ''} ·{' '}
                <span className="num">{groups.skip.length}</span> sujet{groups.skip.length > 1 ? 's' : ''} écarté
                {groups.skip.length > 1 ? 's' : ''}
                {groups.legacyRefresh.length > 0 && (
                  <>
                    {' '}· <span className="num">{groups.legacyRefresh.length}</span> ancienne
                    {groups.legacyRefresh.length > 1 ? 's' : ''} mise{groups.legacyRefresh.length > 1 ? 's' : ''} à jour non
                    produite{groups.legacyRefresh.length > 1 ? 's' : ''}
                  </>
                )}
                {' '}sur {plan.cycle_duration_days} jours ·{' '}
              </>
            ) : (
              <>
                {items.length} page{items.length > 1 ? 's' : ''} sur {plan.cycle_duration_days} jours ·{' '}
              </>
            )}
            {formatMetric(words, 'compact')} mots estimés · plan créé le {formatDate(plan.created_at)}
          </p>
        </div>

        <div className="strategy-plan__actions">
          {confirmable ? (
            <>
              <label className="meta" htmlFor={`cycle-days-${plan.id}`}>Durée</label>
              <select
                id={`cycle-days-${plan.id}`}
                className="input strategy-plan__days"
                value={days}
                onChange={(event) => setDays(Number(event.target.value))}
                disabled={busy}
              >
                {CYCLE_DURATIONS.map((value) => <option key={value} value={value}>{value} jours</option>)}
              </select>
              <Button
                variant="ghost"
                icon={RefreshCw}
                loading={planning}
                disabled={busy && !planning}
                onClick={() => onGenerate(days)}
                title="Écrit un nouveau plan à partir des sujets validés."
              >
                {planning ? planningLabel : 'Régénérer'}
              </Button>
              <Button
                icon={CheckCircle2}
                loading={confirming}
                disabled={busy}
                onClick={async () => {
                  setConfirming(true)
                  try { await onConfirm(plan) } finally { setConfirming(false) }
                }}
              >
                Confirmer et lancer le cycle
              </Button>
            </>
          ) : (
            <>
              {running && (
                <Link href={calendarHref} className="btn-secondary">
                  <CalendarDays size={15} aria-hidden="true" /> Voir le calendrier
                </Link>
              )}
              <Button
                variant="ghost"
                icon={RefreshCw}
                loading={planning}
                disabled={busy && !planning}
                onClick={() => onGenerate()}
                title="Écrit un nouveau plan à partir des sujets validés."
              >
                {planning ? planningLabel : 'Régénérer un plan'}
              </Button>
            </>
          )}
        </div>
      </div>

      <p className="meta">{cycleNote(plan, campaign, queue, old)}</p>

      <QueueState queue={queue} campaignId={campaign.id} />
      {emptyDays > 0 && (
        <Notice
          inline
          tone="warning"
          title={`${groups.create.length} page${plural(groups.create.length)} pour ${plannedDays} jours de publication`}
          body={`Il manque ${emptyDays} sujet${plural(emptyDays)} validé${plural(emptyDays)} pour remplir ce cycle : ${emptyDays > 1 ? 'ces jours resteront vides' : 'ce jour restera vide'}.`}
        />
      )}
      <SerpStatusLine />

      {old ? (
        <details className="inset old-plan">
          <summary className="old-plan__summary">
            <ChevronRight size={14} className="old-plan__chevron" aria-hidden="true" />
            <span className="old-plan__title">Ancienne méthode</span>
            <span className="old-plan__text">les pages de ce plan, écrit avant le choix des sujets</span>
          </summary>
          <div className="old-plan__body">{briefs}</div>
        </details>
      ) : briefs}
    </div>
  )
}

// ─── Les groupes d'un plan ───────────────────────────────────────────────────

type RefreshAction = Extract<PlanItemAction, { kind: 'refresh' }>
type SkipAction = Extract<PlanItemAction, { kind: 'skip' }>

interface PlanGroups {
  create: PlanPreviewItem[]
  /** Les mises à jour d'un ANCIEN plan : affichées, jamais produites. */
  legacyRefresh: Array<{ item: PlanPreviewItem; action: RefreshAction }>
  skip: Array<{ item: PlanPreviewItem; action: SkipAction }>
}

/**
 * `item.action?.kind ?? 'create'` — et rien d'autre.
 *
 * Un plan écrit avant les verdicts n'en porte aucun : ses briefs tombent
 * intégralement dans les nouvelles pages, ce qu'ils étaient. Leur inventer un
 * verdict rétroactif ferait afficher une décision que personne n'a prise.
 */
function groupByAction(items: PlanPreviewItem[]): PlanGroups {
  const groups: PlanGroups = { create: [], legacyRefresh: [], skip: [] }

  for (const item of items) {
    const action = item.action
    if (action?.kind === 'refresh') groups.legacyRefresh.push({ item, action })
    else if (action?.kind === 'skip') groups.skip.push({ item, action })
    else groups.create.push(item)
  }

  return groups
}

/**
 * Ce que la liste ne dit pas d'elle-même : les ABSENCES, et les lignes d'un
 * ancien plan qui ne seront pas produites.
 *
 * Sur un plan relu depuis la base sans aucun verdict, on ne dit rien de plus :
 * un « 0 écarté » y serait une mesure jamais faite.
 */
function PlanLede({ groups, hasVerdicts, paused }: { groups: PlanGroups; hasVerdicts: boolean; paused: boolean }) {
  if (!hasVerdicts) {
    return (
      <p className="meta">
        Ce plan ne porte aucun verdict sur les pages existantes : tous ses briefs s’affichent comme de nouvelles
        pages, ce qu’ils étaient au moment de sa création.
      </p>
    )
  }

  const lines: string[] = []
  if (groups.legacyRefresh.length > 0) {
    lines.push(
      groups.legacyRefresh.length === 1
        ? 'Une ligne de cet ancien plan prévoyait la mise à jour d’une page existante : le moteur ne met plus à jour les pages, elle ne sera pas produite.'
        : `${groups.legacyRefresh.length} lignes de cet ancien plan prévoyaient la mise à jour de pages existantes : le moteur ne met plus à jour les pages, elles ne seront pas produites.`,
    )
  }
  if (groups.skip.length === 0 && !paused) {
    lines.push('Aucun sujet écarté : les créneaux de ce cycle produiront tous une page.')
  }
  if (lines.length === 0) return null

  return (
    <div className="plan-lede">
      {lines.map((line) => <p key={line} className="meta">{line}</p>)}
    </div>
  )
}

/**
 * Ce que la résolution d'adresse a RÉELLEMENT pu prouver, au moment du plan.
 *
 * Trois états et pas deux : le vert n'apparaît que sur une vérification qui a
 * eu lieu. En régime aveugle, `takenPaths` ne contient que les adresses posées
 * par ce plan-ci, et écrire « adresse vérifiée libre » ferait passer une
 * ignorance pour une garantie. Un plan sans verdict n'affiche RIEN — `null`,
 * pas un verdict inventé pour un plan relu depuis la base.
 */
function storedAddressVerdict(item: PlanPreviewItem): AddressVerdict | null {
  const action = item.action
  if (action?.kind !== 'create') return null

  const slug: SlugResolutionDto = action.slug

  if (slug.status === 'free') {
    return { tone: 'good', inline: 'adresse vérifiée libre', detail: 'Adresse vérifiée libre au moment du plan.' }
  }

  if (slug.status === 'disambiguated') {
    return {
      tone: 'info',
      inline: 'adresse ajustée',
      detail: `L’adresse proposée était déjà prise (/${slug.from}). Le moteur a ajouté « ${slug.token} » pour la distinguer.`,
    }
  }

  return { tone: 'muted', inline: 'adresse non vérifiée', detail: slug.reason }
}

// ─── La file des sujets ──────────────────────────────────────────────────────

/** Ce qui attend derrière le plan, et le chemin pour en ajouter (PLAN-4). */
function QueueState({ queue, campaignId }: { queue: QueueCounts | undefined; campaignId: string }) {
  if (!queue) return null
  const href = `/strategy/${campaignId}/mots-cles`
  const { validated, proposed, researching } = queue

  if (validated === 0 && proposed === 0 && researching) {
    return (
      <Notice
        inline
        tone="info"
        title="Recherche de mots-clés en cours"
        body="Vous choisirez les sujets dès qu’elle est finie. Le prochain cycle partira de ce choix."
        action={{ label: 'Suivre la recherche', href }}
      />
    )
  }
  if (validated > 0) {
    return (
      <p className="meta">
        <span className="num">{validated}</span> sujet{plural(validated)} validé{plural(validated)} attend{validated > 1 ? 'ent leur' : ' son'}
        {' '}jour au calendrier. <Link href={href} className="btn-link">Voir les sujets</Link>
      </p>
    )
  }
  return (
    <Notice
      inline
      tone="warning"
      title="Aucun sujet validé en attente"
      body={
        proposed > 0
          ? `Le prochain cycle attendra votre choix : ${proposed} sujet${plural(proposed)} proposé${plural(proposed)} à valider ou à écarter.`
          : 'Le prochain cycle attendra : relancez la recherche de mots-clés, puis validez des sujets.'
      }
      action={{ label: proposed > 0 ? 'Choisir les sujets' : 'Chercher des sujets', href }}
    />
  )
}

// ─── Shared bits ─────────────────────────────────────────────────────────────

function LoadingPanel({ label }: { label: string }) {
  return (
    <div className="glass-card loading-card">
      <Loader2 size={22} className="animate-spin" color="var(--ink-faint)" />
      <span className="meta">{label}</span>
    </div>
  )
}

function formatDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })
}
