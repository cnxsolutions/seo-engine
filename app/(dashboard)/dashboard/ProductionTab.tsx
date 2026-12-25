// ─────────────────────────────────────────────────────────────────────────────
// Ce que l'outil a écrit — un site, ou tous
//
// Nos propres lignes, jamais un chiffre de Google. Les pages à venir et les
// raisons d'un refus se lisent dans « Pages » : ici, seulement des totaux, les
// dernières pages et le journal, pour comprendre une panne.
// ─────────────────────────────────────────────────────────────────────────────

import Link from 'next/link'
import { JOB_HISTORY_DAYS, type ProductionMetrics } from '@/app/api/dashboard/metrics'
import { LineChart } from '@/components/charts'
import { EmptyState, StatTile, StatusBadge } from '@/components/ui'
import { counted } from '@/lib/home/state'
import { pagesHref } from '@/lib/pages/state'
import { pageTypeLabel } from '@/lib/types'
import { Panel } from './ui-bits'
import './dashboard.css'
import { formatCount, formatDateTime, formatDay, formatDuration } from './viz'

const JOB_TYPE_LABELS: Record<string, string> = {
  campaign: 'Écriture',
  editorial_slot: 'Page prévue',
  publish: 'Publication',
}

/** The words of « Pages ». */
const PAGE_LABELS: Record<string, string> = {
  published: 'Publiée',
  publishing: 'Envoi au site',
  generated: 'Écrite',
  rejected: 'Refusée',
  failed: 'Non écrite',
}

/** A curve over one or two points is decoration; below this the screen says so instead. */
const MIN_DAYS_FOR_A_CURVE = 3

/** `siteId`: the site the figures are of; without it, every site. */
export function ProductionTab({ metrics, siteId }: { metrics: ProductionMetrics; siteId?: string }) {
  const { counts, allTime, activeDays, perDay, recent, unreadable, averageGenerationMs } = metrics

  if (unreadable.includes('pages')) {
    return (
      <EmptyState
        variant="error"
        title="Pages écrites illisibles"
        description="Les pages écrites n’ont pas pu être lues. Aucun chiffre n’est montré plutôt que des zéros : actualisez dans un instant."
      />
    )
  }
  if (unreadable.length === 0 && !metrics.hasHistory && metrics.runs.length === 0) {
    return (
      <EmptyState
        variant="no-data"
        title="L’outil n’a encore rien écrit"
        description="Une page s’écrit quand un sujet est choisi et que l’écriture est lancée."
        action={{ label: 'Choisir les sujets', href: siteId ? `/sites/${siteId}/sujets` : '/dashboard' }}
      />
    )
  }

  return (
    <div>
      <div className="kpi-row dashboard-row">
        <StatTile label="Pages écrites" value={counts.produced} hint={`${formatCount(allTime.produced)} depuis le début`} />
        <StatTile label="Publiées" value={counts.published} hint={`${formatCount(allTime.published)} depuis le début`} />
        <StatTile label="Refusées au contrôle" value={counts.rejected} hint={`sur ${counted(counts.attempted, 'essai')}`} />
        <StatTile label="Non écrites" value={counts.failed} hint="Arrêtées en route" />
      </div>

      <div className="dashboard-grid">
        <Panel title="Pages écrites par jour">
          {activeDays >= MIN_DAYS_FOR_A_CURVE ? (
            <LineChart
              series={[{ id: 'produced', name: 'Pages écrites', slot: 1, points: perDay.map((day) => ({ label: formatDay(day.date), value: day.produced })) }]}
              area
              height={190}
            />
          ) : (
            <p className="meta dashboard__lead">
              {activeDays === 0 ? 'Aucune page écrite sur la période.' : `Des pages écrites sur ${counted(activeDays, 'jour')} seulement : trop peu pour une courbe.`}
            </p>
          )}
        </Panel>

        <Panel
          title="Dernières pages"
          action={siteId && <Link href={pagesHref(siteId)} className="btn-link">Voir toutes les pages</Link>}
        >
          {recent.length === 0 ? (
            <p className="meta dashboard__flush">Aucune page écrite sur la période.</p>
          ) : (
            <ul className="dashboard-list">
              {recent.map(({ id, title, pageType, city, createdAt, status, publishedUrl }) => (
                <li key={id} className="dashboard-list__item dashboard-list__item--split">
                  <span className="dashboard-list__body">
                    <span className="truncate dashboard-list__title dashboard-list__title--strong">{title || 'Page sans titre'}</span>
                    <span className="meta">{[pageType && pageTypeLabel(pageType), city, formatDateTime(createdAt)].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="dashboard-list__end">
                    <StatusBadge status={status} label={PAGE_LABELS[status]} />
                    {publishedUrl && <a href={publishedUrl} target="_blank" rel="noopener noreferrer" className="btn-link">Ouvrir</a>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Journal metrics={metrics} averageMs={averageGenerationMs} />
    </div>
  )
}

/** What ran, and what stopped it: opened when something looks wrong. */
function Journal({ metrics: { runs, runStats, unreadable }, averageMs }: { metrics: ProductionMetrics; averageMs: number | null }) {
  return (
    <details className="panel dashboard-journal">
      <summary>Journal des {JOB_HISTORY_DAYS} derniers jours</summary>
      {runs.length === 0 ? (
        <p className="meta dashboard__flush">{unreadable.includes('journal') ? 'Le journal n’a pas pu être lu. Actualisez dans un instant.' : 'Rien n’a tourné sur la période.'}</p>
      ) : (
        <>
          <p className="meta dashboard__lead">
            {runStats.map(({ jobType, total, failed }) => `${JOB_TYPE_LABELS[jobType] ?? jobType} : ${formatCount(total)}${failed > 0 ? `, dont ${counted(failed, 'échec')}` : ''}`).join('. ')}.
            {averageMs !== null && ` Une page s’écrit en ${formatDuration(averageMs)} en moyenne.`}
            {runs.length < runStats.reduce((sum, { total }) => sum + total, 0) && ` Les ${runs.length} plus récents :`}
          </p>
          <div className="scroll-x">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Quand</th>
                  <th scope="col">Quoi</th>
                  <th scope="col">Résultat</th>
                  <th scope="col" className="cell-num">Durée</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run, index) => (
                  <tr key={`${run.executedAt}-${index}`}>
                    <td className="cell-num dashboard-cell--when">{formatDateTime(run.executedAt)}</td>
                    <td>{JOB_TYPE_LABELS[run.jobType] ?? run.jobType}</td>
                    <td>
                      <StatusBadge status={run.status} />
                      {run.errorMessage && <div className="meta dashboard-cell__error">{run.errorMessage}</div>}
                    </td>
                    <td className="cell-num dashboard-cell--nowrap">{formatDuration(run.durationMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </details>
  )
}
