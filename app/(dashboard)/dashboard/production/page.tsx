// ─────────────────────────────────────────────────────────────────────────────
// Ce que l'outil a fabriqué, tous sites confondus — le détail de l'accueil
//
// Deux blocs qui n'ont de sens que tous sites ensemble : la production (nos
// propres lignes, jamais un chiffre de Google) et « avant / après » les sujets
// validés, parce que la méthode a changé partout le même jour (M6). Ils étaient
// sur l'accueil, qui dit désormais ce qui se passe et ce qu'il y a à faire (U2).
// ─────────────────────────────────────────────────────────────────────────────

import { Factory } from 'lucide-react'
import { Suspense } from 'react'
import { getProductionMetrics, resolvePeriod } from '@/app/api/dashboard/metrics'
import { PageHeader } from '@/components/ui'
import { DashboardFilters } from '../DashboardFilters'
import { MethodReport, MethodReportLoading } from '../MethodReport'
import { ProductionTab } from '../ProductionTab'
import '../dashboard.css'

export const dynamic = 'force-dynamic'

export default async function ProductionPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { days: raw } = await searchParams
  const days = resolvePeriod(Array.isArray(raw) ? raw[0] : raw)

  return (
    <div>
      <PageHeader
        icon={Factory}
        badge="Accueil"
        title="Pages écrites"
        subtitle="Ce que l’outil a écrit et publié, tous sites confondus. Le détail d’un site se lit dans ses Performances."
        backHref="/dashboard"
      />

      <Suspense fallback={<div className="dashboard__filters-placeholder" />}>
        <DashboardFilters days={days} />
      </Suspense>

      <Suspense key={days} fallback={<p className="meta" role="status">Lecture de la production…</p>}>
        <Production days={days} />
      </Suspense>

      <div className="dashboard-grid dashboard-grid--spaced">
        <Suspense fallback={<MethodReportLoading />}>
          <MethodReport />
        </Suspense>
      </div>
    </div>
  )
}

const Production = async ({ days }: { days: number }) => (
  <ProductionTab metrics={await getProductionMetrics(null, days)} scopeLabel="tous les sites" />
)
