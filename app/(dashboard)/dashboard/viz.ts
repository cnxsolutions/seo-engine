// ─────────────────────────────────────────────────────────────────────────────
// Dashboard formatters
//
// This file used to also declare a palette — a violet/orange pair, its own
// ordinal ramp and its own status steps, all as raw hex. That palette was
// written in parallel with `components/tokens.css` and disagreed with it: the
// dashboard painted its charts in the old generic violet while every other view
// had moved to the deep blue of the design system. There is one palette now, and
// it lives in tokens.css; the shared charts read it through CSS variables, so
// nothing here has to know a colour at all.
//
// What remains is French number formatting, and it delegates to `formatMetric`
// from components/ui for the same reason: two implementations of "how do we
// print a number" drift, and one of them was built on `Intl.NumberFormat`, whose
// grouping character has changed between Node releases — a hydration mismatch on
// every figure the day a chart tooltip prints one client-side.
// ─────────────────────────────────────────────────────────────────────────────

import { formatMetric } from '@/components/ui'

export function formatCount(value: number): string {
  return formatMetric(value, 'number')
}

/** Takes a RATIO (0.032), not percentage points. */
export function formatPercent(ratio: number, decimals = 2): string {
  return formatMetric(ratio * 100, 'percent', { decimals })
}

/** Takes MILLISECONDS, which is what `job_executions.duration_ms` stores. */
export function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—'
  if (ms < 1000) return `${Math.round(ms)} ms`
  return formatMetric(ms / 1000, 'duration')
}

// ─── Dates ───────────────────────────────────────────────────────────────────
//
// The short day comes from components/ui, where it has its one implementation.
// `formatDateTime` stays local: its `jj/mm hh:mm` shape belongs to the journal.
//
// `Intl.DateTimeFormat` is safe here where `Intl.NumberFormat` was not: the
// screens that read it are server components, so it runs once on the server and
// crosses to the client as a finished string.

export { formatDay } from '@/components/ui'

const DATE_TIME = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

export function formatDateTime(iso: string): string {
  return DATE_TIME.format(new Date(iso))
}
