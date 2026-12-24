// ─────────────────────────────────────────────────────────────────────────────
// Avant / après (M6, MES-4) — les pages nées d'un sujet validé et les autres
//
// La seule mesure Google de cet écran, parce qu'elle n'a de sens que tous sites
// confondus : la méthode a changé pour tout l'outil. Chaque page est jugée au
// même âge, ses 30 premiers jours : comparer des totaux donnerait raison aux
// plus anciennes.
// ─────────────────────────────────────────────────────────────────────────────

import { Loader2, Scale } from 'lucide-react'
import { Notice } from '@/components/ui'
import { readMethodReport, type MethodFigures, type MethodReport as Report } from '@/lib/keywords/campaign-store'
import { Panel } from './ui-bits'
import { formatCount, formatPercent } from './viz'

const perPage = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })

const share = (part: number, whole: number) => (whole > 0 ? `${formatCount(part)} (${formatPercent(part / whole, 0)})` : '—')
const average = (total: number, pages: number) => (pages > 0 ? perPage.format(total / pages) : '—')

const ROWS: ReadonlyArray<{ label: string; value: (figures: MethodFigures) => string }> = [
  { label: 'Pages écrites', value: (f) => formatCount(f.written) },
  { label: 'Publiées', value: (f) => share(f.published, f.written) },
  { label: 'Refusées au contrôle', value: (f) => share(f.refused, f.written) },
  { label: 'En échec', value: (f) => share(f.failed, f.written) },
  { label: 'En ligne depuis 30 jours ou plus', value: (f) => formatCount(f.measured) },
  { label: 'Montrées par Google', value: (f) => share(f.shown, f.measured) },
  { label: 'Impressions par page', value: (f) => average(f.impressions, f.measured) },
  { label: 'Clics par page', value: (f) => average(f.clicks, f.measured) },
]

export async function MethodReport() {
  const report = await readMethodReport().catch((error: unknown): Report | null => {
    console.error('[tableau de bord] avant / après :', error instanceof Error ? error.message : error)
    return null
  })
  if (!report) return <Notice tone="critical" title="Avant / après illisible" body="Les mesures n’ont pas pu être lues. Rechargez la page dans un instant." />

  return (
    <Panel
      title="Avant / après : écrire depuis un sujet validé"
      subtitle="« Après » : les pages nées d’un sujet validé ; « Avant » : toutes les autres. Tous les sites, depuis le début. Les trois dernières lignes portent sur les 30 premiers jours de chaque page."
      icon={Scale}
    >
      <div className="scroll-x">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Mesure</span></th>
              <th scope="col" className="cell-num">Avant</th>
              <th scope="col" className="cell-num">Après</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(({ label, value }) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td className="cell-num">{value(report.before)}</td>
                <td className="cell-num">{value(report.after)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {report.after.measured === 0 && (
        <p className="meta dashboard__note">
          Aucune page née d’un sujet validé n’a encore 30 jours de mesures : la comparaison se remplira d’elle-même.
        </p>
      )}
    </Panel>
  )
}

export function MethodReportLoading() {
  return (
    <div className="glass-card loading-card">
      <Loader2 size={22} className="animate-spin" color="var(--ink-faint)" />
      <span className="meta">Lecture de la comparaison avant / après…</span>
    </div>
  )
}
