'use client'

// ─────────────────────────────────────────────────────────────────────────────
// Le plan du cycle, lisible : une liste de briefs et un panneau de détail
//
// Le plan vivait dans un tableau de neuf colonnes avec un champ dans chaque
// cellule : le titre y était coupé au vingt-cinquième caractère, l'adresse
// tronquée, et la colonne « Requête » sortait de l'écran. Un brief que
// l'opérateur ne peut pas LIRE est un brief qu'il ne juge pas — et c'est à
// cette étape, avant le premier jeton, que le refuser coûte zéro.
//
// Une ligne par brief, le titre et l'adresse en entier ; le brief ouvert se lit
// dans le panneau de droite (en dessous de la liste sur un téléphone). Rien ne
// s'y retape : une page part d'un sujet validé (M5b), et c'est là, dans
// « Mots-clés », qu'on en change.
//
// LES MISES À JOUR N'EXISTENT PLUS. Le moteur ne planifie plus la mise à jour
// de pages existantes (décision du propriétaire, 17/10/2026). Un ancien plan
// relu depuis la base peut encore porter des lignes 'refresh' : elles restent
// affichées — les taire ferait disparaître des créneaux que l'opérateur a vus —
// mais grisées et marquées « Mise à jour (ancien plan) — ne sera pas produite ».
// Aucun texte ne les présente plus comme une option.
//
// AUCUNE LOGIQUE DE VERDICT ICI. Le composant ne sait pas ce qu'est une adresse
// libre : l'écran relit le verdict que le planificateur a enregistré. Le
// composant affiche, il ne juge pas.
// ─────────────────────────────────────────────────────────────────────────────

import { useId, type ReactNode } from 'react'
import { CircleCheck, X } from 'lucide-react'
import { StatusBadge, formatDayLong, formatMetric, formatWeekday, formatDay } from '@/components/ui'
import { volumeLabel } from '@/lib/keywords/labels'
import { pageTypeLabel, type PlanItemBrief } from '@/lib/types'

/** Une couleur et un mot, jamais la couleur seule. */
export type VerdictTone = 'good' | 'info' | 'muted'

/**
 * Ce qu'un écran sait dire d'une adresse proposée.
 *
 * `inline` suit l'adresse dans la liste (« adresse libre ») ; `detail` est la
 * phrase entière dans le panneau, celle qui dit ce que la donnée PROUVE.
 */
export interface AddressVerdict {
  tone: VerdictTone
  inline: string
  detail: string
}

export type PlanActionKind = 'create' | 'refresh' | 'skip'

/** `item.action?.kind ?? 'create'` — un plan antérieur aux verdicts ne porte rien. */
export function planActionKind(item: PlanItemBrief): PlanActionKind {
  return item.action?.kind ?? 'create'
}

/** Ce qu'une ancienne ligne de mise à jour devient, dit en une fois. */
const LEGACY_REFRESH_NOTE = 'ne sera pas produite'

export interface PlanBriefListProps {
  items: PlanItemBrief[]
  selectedId: string | null
  onSelect: (id: string | null) => void
  /**
   * Le verdict d'adresse d'un brief à créer, ou `null` quand l'écran n'en a
   * aucun — un plan relu depuis la base, par exemple, n'affiche RIEN plutôt
   * qu'un verdict inventé. Les anciennes lignes de mise à jour et les briefs
   * écartés ne passent pas par ici : leur adresse n'est pas à juger.
   */
  verdictFor: (item: PlanItemBrief) => AddressVerdict | null
}

/**
 * L'identité d'une ligne pour la sélection.
 *
 * Les plans écrits par le moteur portent toujours un id ; un plan ancien relu
 * depuis la base peut en manquer, et deux lignes sans id se confondraient. Le
 * rang sert alors de repli : ce n'est qu'une clé d'affichage.
 */
function keyOf(item: PlanItemBrief, index: number): string {
  return item.id || `#${index}`
}

function displayPath(slug: string): string {
  return `/${slug.replace(/^\/+/, '')}`
}

export function PlanBriefList({ items, selectedId, onSelect, verdictFor }: PlanBriefListProps) {
  // Trié par date, comme le calendrier qu'il deviendra : l'ordre du planificateur
  // est déjà chronologique, mais un sujet remplacé garde la date de son créneau.
  const ordered = items
    .map((item, index) => ({ item, key: keyOf(item, index) }))
    .sort((a, b) => a.item.scheduled_date.localeCompare(b.item.scheduled_date))

  const selected = ordered.find((row) => row.key === selectedId) ?? null

  return (
    <div className="plan-brief-layout">
      <section className="plan-brief-list" aria-label="Briefs du cycle">
        <div className="plan-brief-list__head">
          <span className="eyebrow">Un brief par ligne — ouvrir pour lire</span>
          <span className="meta">Trié par date</span>
        </div>

        {ordered.length === 0 ? (
          <p className="meta plan-brief__flush">Ce plan ne contient aucun brief.</p>
        ) : (
          <ul className="plan-brief-list__rows">
            {ordered.map(({ item, key }) => (
              <li key={key}>
                <BriefRow
                  item={item}
                  selected={key === selectedId}
                  verdict={planActionKind(item) === 'create' ? verdictFor(item) : null}
                  onOpen={() => onSelect(key)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <BriefDetail
        row={selected}
        verdict={selected && planActionKind(selected.item) === 'create' ? verdictFor(selected.item) : null}
        onClose={() => onSelect(null)}
      />
    </div>
  )
}

// ─── La ligne ────────────────────────────────────────────────────────────────

/**
 * Ce que ce brief fait au site qui existe déjà.
 *
 * `StatusBadge` porte déjà 'create' dans le vocabulaire partagé — on le lit, on
 * n'écrit pas un second dictionnaire ici. Une ligne 'refresh' ne vient que d'un
 * ancien plan : son badge le dit, en gris, et ne reprend PAS le « Mise à jour »
 * bleu du vocabulaire partagé, qui la ferait lire comme une action à venir. Un
 * plan antérieur aux verdicts n'en porte aucun : il s'affiche en « Nouvelle
 * page », ce qu'il était, sans qu'on lui invente une décision rétroactive.
 */
export function ActionBadge({ kind }: { kind: PlanActionKind }) {
  if (kind === 'skip') return <span className="badge badge-muted">Écarté</span>
  if (kind === 'refresh') return <span className="badge badge-muted">Mise à jour (ancien plan)</span>
  return <StatusBadge status={kind} />
}

function BriefRow({
  item, selected, verdict, onOpen,
}: {
  item: PlanItemBrief
  selected: boolean
  verdict: AddressVerdict | null
  onOpen: () => void
}) {
  const action = item.action
  const kind = planActionKind(item)
  // Une ancienne mise à jour se grise comme un sujet écarté : ni l'une ni
  // l'autre ne produira de page.
  const skipped = kind !== 'create'

  return (
    // Un vrai bouton, pas une div cliquable : il se tabule, s'active au clavier,
    // et `aria-current` dit au lecteur d'écran laquelle des lignes est ouverte.
    <button
      type="button"
      className={`plan-brief${skipped ? ' plan-brief--skipped' : ''}`}
      aria-current={selected ? 'true' : undefined}
      onClick={onOpen}
    >
      <span className="plan-brief__date">
        <span className="plan-brief__day">{formatDay(item.scheduled_date)}</span>
        <span className="meta">{formatWeekday(item.scheduled_date)}</span>
      </span>

      <span className="plan-brief__body">
        <span className="plan-brief__tags">
          <ActionBadge kind={kind} />
          {!skipped && <span className="chip">{pageTypeLabel(item.page_type)}</span>}
          {item.client_request_id && <span className="chip" title="Recherche demandée par le client depuis son espace">Demande du client</span>}
          {(item.replaced_subjects?.length ?? 0) > 0 && <span className="chip" title="Le sujet prévu était déjà couvert sur le site : le créneau en a reçu un autre">Sujet remplacé</span>}
          <span className="meta">
            {action?.kind === 'skip'
              ? action.reasons[0] ?? 'Aucun motif enregistré.'
              : action?.kind === 'refresh'
                ? `page existante · ${LEGACY_REFRESH_NOTE}`
                : `${item.search_intent || '—'} · ${formatMetric(item.estimated_word_count, 'number')} mots`}
          </span>
        </span>

        <span className="plan-brief__title">{item.proposed_title || 'Sans titre'}</span>

        {action?.kind === 'skip' ? (
          <span className="plan-brief__slug">Aucune page ne sera produite.</span>
        ) : action?.kind === 'refresh' ? (
          <span className="plan-brief__slug mono">
            {action.targetPath}
            <span className="plan-brief__verdict verdict--muted"> · {LEGACY_REFRESH_NOTE}</span>
          </span>
        ) : (
          <span className="plan-brief__slug mono">
            {displayPath(item.proposed_slug)}
            {verdict && <span className={`plan-brief__verdict verdict--${verdict.tone}`}> · {verdict.inline}</span>}
          </span>
        )}
      </span>

      <span className="plan-brief__open" aria-hidden="true">{selected ? 'Ouvert' : 'Ouvrir ›'}</span>
    </button>
  )
}

// ─── Le panneau ──────────────────────────────────────────────────────────────

/** Le verdict sous l'adresse : la phrase entière, avec son glyphe quand il est bon. */
function VerdictLine({ verdict }: { verdict: AddressVerdict }) {
  return (
    <p className={`meta verdict--${verdict.tone} plan-brief__verdict`}>
      {verdict.tone === 'good' && <CircleCheck size={11} aria-hidden="true" />}
      {verdict.detail}
    </p>
  )
}

/** Un intitulé et sa valeur — le même étiquetage que les champs. */
function ReadField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="field-label">{label}</div>
      <div className="plan-brief-detail__value">{children}</div>
    </div>
  )
}

function BulletList({ lines }: { lines: string[] }) {
  return (
    <ul className="plan-brief-detail__list">
      {lines.map((line, index) => <li key={`${index}-${line}`}>{line}</li>)}
    </ul>
  )
}

function BriefDetail({
  row, verdict, onClose,
}: {
  row: { item: PlanItemBrief; key: string } | null
  verdict: AddressVerdict | null
  onClose: () => void
}) {
  const headingId = `${useId()}-heading`

  if (!row) {
    return (
      <aside className="plan-brief-detail" aria-label="Détail du brief">
        <p className="meta plan-brief__flush">
          Ouvrez un brief dans la liste pour le lire en entier.
        </p>
      </aside>
    )
  }

  const { item } = row
  const action = item.action
  const kind = planActionKind(item)

  return (
    <aside className="plan-brief-detail" aria-labelledby={headingId}>
      <div className="plan-brief-detail__head">
        <span className="eyebrow" id={headingId}>Brief du {formatDayLong(item.scheduled_date)}</span>
        <button type="button" className="btn-icon" onClick={onClose} aria-label="Fermer le détail">
          <X size={15} />
        </button>
      </div>

      <div className="plan-brief__tags">
        <ActionBadge kind={kind} />
        {kind === 'create' && <span className="chip">{pageTypeLabel(item.page_type)}</span>}
        {item.client_request_id && <span className="chip" title="Recherche demandée par le client depuis son espace">Demande du client</span>}
        {(item.replaced_subjects?.length ?? 0) > 0 && <span className="chip" title="Le sujet prévu était déjà couvert sur le site : le créneau en a reçu un autre">Sujet remplacé</span>}
        {kind === 'create' && (
          <span className="meta">{item.search_intent || '—'} · {formatMetric(item.estimated_word_count, 'number')} mots</span>
        )}
      </div>

      <ReadField label="Titre">
        <span className={kind !== 'create' ? 'plan-brief-detail__struck' : undefined}>{item.proposed_title || 'Sans titre'}</span>
      </ReadField>

      {action?.kind === 'skip' ? (
        <ReadField label="Pourquoi ce sujet est écarté">
          {action.reasons.length > 0 ? <BulletList lines={action.reasons} /> : <span className="meta">Aucun motif enregistré.</span>}
          <p className="meta plan-brief__note">Aucune page ne sera produite pour ce créneau.</p>
        </ReadField>
      ) : action?.kind === 'refresh' ? (
        <>
          <ReadField label="Page existante visée">
            <span className="mono">{action.targetPath}</span>
            <p className="meta plan-brief__note">
              Mise à jour (ancien plan) — ne sera pas produite : le moteur ne met plus à jour les pages existantes.
              Aucune page ne sera écrite pour ce créneau, et cette page restera telle qu’elle est.
            </p>
          </ReadField>
          {/* Les phrases du domaine, RECOPIÉES TELLES QUELLES : elles portent
              les chiffres qui avaient décidé, et les reformuler couperait le
              seul lien entre l'ancienne décision et sa mesure. */}
          <ReadField label="Ce qui motivait cette ligne">
            {action.evidence.length > 0 ? <BulletList lines={action.evidence} /> : <span className="meta">Aucun motif enregistré.</span>}
          </ReadField>
        </>
      ) : (
        <ReadField label="Adresse">
          <span className="mono">{displayPath(item.proposed_slug)}</span>
          {verdict && <VerdictLine verdict={verdict} />}
        </ReadField>
      )}

      <ReadField label="Requête visée">
        {item.target_keyword || '—'}
        <KeywordMeta item={item} />
      </ReadField>

      {kind === 'create' && (
        <>
          {item.search_suggestions && item.search_suggestions.length > 0 && (
            <ReadField label="Ce que les gens tapent (Google / Bing)">
              <span className="plan-brief__chips">
                {item.search_suggestions.map((line) => <span key={line} className="chip">{line}</span>)}
              </span>
              <p className="meta plan-brief__sub">
                Suggestions affichées sous la barre de recherche au moment du plan — une formulation réelle, pas un volume.
              </p>
            </ReadField>
          )}

          {item.people_also_ask && item.people_also_ask.length > 0 && (
            <ReadField label="Questions posées par Google">
              <BulletList lines={item.people_also_ask} />
            </ReadField>
          )}

          <ReadField label="Plan de la page">
            {item.outline.length > 0 ? (
              <ol className="plan-brief-detail__list">
                {item.outline.map((line, index) => <li key={`${index}-${line}`}>{line}</li>)}
              </ol>
            ) : (
              <span className="meta">Aucune trame proposée.</span>
            )}
          </ReadField>

          <ReadField label="Ce que la page doit citer">
            {item.required_entities.length > 0
              ? item.required_entities.join(', ')
              : <span className="meta">Rien d’imposé.</span>}
          </ReadField>

          {item.rationale && (
            <ReadField label="Pourquoi ce brief">{item.rationale}</ReadField>
          )}

          {item.replaced_subjects && item.replaced_subjects.length > 0 && (
            <ReadField label="Sujets remplacés">
              <BulletList lines={item.replaced_subjects.map((subject) => subject.reason)} />
            </ReadField>
          )}

          {item.competitor_insights.length > 0 && (
            <ReadField label="Vu chez les concurrents">
              <BulletList lines={item.competitor_insights} />
            </ReadField>
          )}
        </>
      )}
    </aside>
  )
}

/** La commune visée, et combien de fois la requête est cherchée : un ancien plan ne le sait pas. */
function KeywordMeta({ item }: { item: PlanItemBrief }) {
  if (!item.target_city && !item.search_volume) return null
  return (
    <p className="meta plan-brief__keyword-meta">
      {item.target_city && <span>{item.target_city}</span>}
      {item.search_volume && <span>{volumeLabel(item.search_volume)}</span>}
    </p>
  )
}
