// ─────────────────────────────────────────────────────────────────────────────
// Dashboard-specific layout pieces
//
// This file used to carry local copies of StatTile, HeroFigure, Meter, EmptyPanel
// and TileGrid, written while components/ui.tsx was being rewritten in parallel.
// They have been deleted: the shared StatTile / HeroFigure / Meter / EmptyState
// are the ones every other view uses, and two implementations of a stat tile is
// exactly the debt this wave was meant to pay off.
//
// What is genuinely left is what the design system does NOT provide and only the
// dashboard needs: a titled panel wrapper over the shared `.panel` classes.
// ─────────────────────────────────────────────────────────────────────────────

import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import './dashboard.css'

// ─── Panel ───────────────────────────────────────────────────────────────────

export function Panel({
  title,
  subtitle,
  icon: Icon,
  action,
  children,
}: {
  title: string
  subtitle?: string
  icon?: LucideIcon
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="panel">
      <header className="panel__header">
        <div className="dashboard-panel__titles">
          <h3 className="card-title dashboard-panel__title">
            {Icon && <Icon size={15} color="var(--ink-faint)" strokeWidth={2} />}
            {title}
          </h3>
          {subtitle && <p className="meta dashboard-panel__subtitle">{subtitle}</p>}
        </div>
        {action}
      </header>
      <div className="panel__body">{children}</div>
    </section>
  )
}
