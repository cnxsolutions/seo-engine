// ─────────────────────────────────────────────────────────────────────────────
// Prospection — the tracking: statuses, rates, automatic segments
// docs/cadrage-leads.md SUIV-1 to SUIV-3 (P6), docs/design.md § 9.7
// ─────────────────────────────────────────────────────────────────────────────
//
// Three readings of the same facts (`lead_company_facts`, migration 039),
// counted in the database: where the companies collected over the period
// stand, the rates by activity, region or source, and the segments e-mails
// left from over the last 90 days, with the switch of their automatic
// sending. The period and the grouping live in the URL.

import Link from 'next/link'
import { ArrowLeft, ChartLine, Eye, Handshake, Inbox, MailX, Radar, Reply, ScanSearch, Send, ThumbsDown, type LucideIcon } from 'lucide-react'
import { SegmentSwitch } from '@/components/leads/SegmentSwitch'
import { EmptyState, formatMetric, formatMoment, Notice, PageHeader, StatTile } from '@/components/ui'
import {
  ACTIVITY_GROUP_LABELS,
  dimensionLabel,
  LEADS_TEXT,
  PROSPECT_STATUS_LABELS,
  REGION_LABELS,
  TRACKING_TEXT,
} from '@/lib/leads/labels'
import { readRates, readSegments, readStatusCounts, type RateRow, type SegmentRow } from '@/lib/leads/tracking'
import { readPageNumber } from '@/lib/page-number'
import {
  AUTO_MIN_SENT,
  DEFAULT_TRACKING_PERIOD,
  DIMENSIONS,
  PROSPECT_STATUSES,
  rate,
  readPeriod,
  TRACKING_PERIODS,
  windowStart,
  type Dimension,
  type ProspectStatus,
  type TrackingPeriod,
} from '@/src/core/domain/leads/tracking'
import '../leads.css'

export const dynamic = 'force-dynamic'

const BASE = '/leads/suivi'

const STATUS_ICONS: Readonly<Record<ProspectStatus, LucideIcon>> = {
  spotted: Radar,
  qualified: ScanSearch,
  ready: Inbox,
  sent: Send,
  viewed: Eye,
  replied: Reply,
  client: Handshake,
  declined: ThumbsDown,
  opposed: MailX,
}

/** `?axe=` in French; the activity without it. */
const DIMENSION_PARAMS: Readonly<Record<Dimension, string | null>> = { activity: null, region: 'region', source: 'source' }

function readDimension(raw: string | string[] | undefined): Dimension {
  const value = Array.isArray(raw) ? raw[0] : raw
  return DIMENSIONS.find((dimension) => DIMENSION_PARAMS[dimension] === value) ?? 'activity'
}

interface Place {
  period: TrackingPeriod
  dimension: Dimension
  page: number
}

function href({ period, dimension, page }: Place): string {
  const params = new URLSearchParams()
  if (period !== DEFAULT_TRACKING_PERIOD) params.set('periode', String(period))
  const axe = DIMENSION_PARAMS[dimension]
  if (axe) params.set('axe', axe)
  if (page > 1) params.set('page', String(page))
  const query = params.toString()
  return query ? `${BASE}?${query}` : BASE
}

interface Screen {
  statuses: Record<ProspectStatus, number>
  rates: RateRow[]
  segments: { rows: SegmentRow[]; lastPage: number }
}

async function readScreen(place: Place): Promise<Screen | null> {
  const now = new Date()
  const since = windowStart(now, place.period)
  try {
    const [statuses, rates, segments] = await Promise.all([
      readStatusCounts(since),
      readRates(place.dimension, since),
      readSegments(place.page, now),
    ])
    return { statuses, rates, segments }
  } catch (error) {
    console.warn('[leads] suivi illisible :', error instanceof Error ? error.message : error)
    return null
  }
}

/** A share, or a dash when nothing was sent. */
const share = (value: number | null): string => (value === null ? '—' : formatMetric(value * 100, 'percent'))

/** A count, and its share of `whole` under it. */
function Figure({ value, whole }: { value: number; whole?: number }) {
  return (
    <>
      {formatMetric(value)}
      {whole !== undefined && <span className="meta leads-tracking__share">{share(rate(value, whole))}</span>}
    </>
  )
}

export default async function LeadTrackingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams
  const place: Place = {
    period: readPeriod(Array.isArray(params.periode) ? params.periode[0] : params.periode),
    dimension: readDimension(params.axe),
    page: readPageNumber(params.page),
  }
  const screen = await readScreen(place)
  const companies = screen ? PROSPECT_STATUSES.reduce((sum, status) => sum + screen.statuses[status], 0) : 0

  return (
    <div className="leads">
      <PageHeader icon={ChartLine} badge={TRACKING_TEXT.eyebrow} title={TRACKING_TEXT.title} subtitle={TRACKING_TEXT.subtitle} />
      <Link href="/leads" className="btn-ghost btn-sm leads__back">
        <ArrowLeft size={13} aria-hidden="true" /> {TRACKING_TEXT.backToLeads}
      </Link>

      {screen === null ? (
        <Notice tone="critical" title={LEADS_TEXT.unreadableTitle} body={LEADS_TEXT.unreadableBody} />
      ) : (
        <>
          <nav className="request-queue-views" aria-label={TRACKING_TEXT.periodsLabel}>
            {TRACKING_PERIODS.map((period) => (
              <Link
                key={period}
                href={href({ ...place, period, page: 1 })}
                className={`request-queue-views__item${period === place.period ? ' request-queue-views__item--active' : ''}`}
                aria-current={period === place.period ? 'page' : undefined}
              >
                {TRACKING_TEXT.period(period)}
              </Link>
            ))}
          </nav>

          <section aria-labelledby="h-statuts">
            <h2 id="h-statuts" className="section-title">{TRACKING_TEXT.statusTitle}</h2>
            <p className="section-subtitle">{TRACKING_TEXT.periodHint(place.period)}</p>
            {companies === 0 ? (
              <EmptyState icon={Radar} title={TRACKING_TEXT.statusTitle} description={TRACKING_TEXT.statusEmpty} />
            ) : (
              <div className="stats-grid">
                {PROSPECT_STATUSES.map((status) => (
                  <StatTile
                    key={status}
                    label={PROSPECT_STATUS_LABELS[status].label}
                    value={screen.statuses[status]}
                    icon={STATUS_ICONS[status]}
                    hint={PROSPECT_STATUS_LABELS[status].hint}
                  />
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="h-taux">
            <h2 id="h-taux" className="section-title">{TRACKING_TEXT.ratesTitle}</h2>
            <p className="section-subtitle">{TRACKING_TEXT.ratesNote}</p>
            <nav className="request-queue-views" aria-label={TRACKING_TEXT.dimensionsLabel}>
              {DIMENSIONS.map((dimension) => (
                <Link
                  key={dimension}
                  href={href({ ...place, dimension })}
                  className={`request-queue-views__item${dimension === place.dimension ? ' request-queue-views__item--active' : ''}`}
                  aria-current={dimension === place.dimension ? 'page' : undefined}
                >
                  {TRACKING_TEXT.dimensions[dimension]}
                </Link>
              ))}
            </nav>
            {screen.rates.length > 0 && (
              <div className="scroll-x">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">{TRACKING_TEXT.dimensions[place.dimension]}</th>
                      <th scope="col" className="cell-num">{TRACKING_TEXT.columns.companies}</th>
                      <th scope="col" className="cell-num">{TRACKING_TEXT.columns.withEmail}</th>
                      <th scope="col" className="cell-num">{TRACKING_TEXT.columns.sent}</th>
                      <th scope="col" className="cell-num">{TRACKING_TEXT.columns.viewed}</th>
                      <th scope="col" className="cell-num">{TRACKING_TEXT.columns.replied}</th>
                      <th scope="col" className="cell-num">{TRACKING_TEXT.columns.clients}</th>
                      <th scope="col" className="cell-num">{TRACKING_TEXT.columns.complaints}</th>
                      <th scope="col" className="cell-num">{TRACKING_TEXT.columns.bounced}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {screen.rates.map(({ key, figures }) => (
                      <tr key={key}>
                        <th scope="row">{dimensionLabel(place.dimension, key)}</th>
                        <td className="cell-num"><Figure value={figures.companies} /></td>
                        <td className="cell-num"><Figure value={figures.withEmail} whole={figures.companies} /></td>
                        <td className="cell-num"><Figure value={figures.sent} /></td>
                        <td className="cell-num"><Figure value={figures.viewed} whole={figures.sent} /></td>
                        <td className="cell-num"><Figure value={figures.replied} whole={figures.sent} /></td>
                        <td className="cell-num"><Figure value={figures.clients} whole={figures.sent} /></td>
                        <td className="cell-num"><Figure value={figures.complaints} whole={figures.sent} /></td>
                        <td className="cell-num"><Figure value={figures.bounced} whole={figures.sent} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="h-segments">
            <h2 id="h-segments" className="section-title">{TRACKING_TEXT.segmentsTitle}</h2>
            <p className="section-subtitle">{TRACKING_TEXT.segmentsBody}</p>
            {screen.segments.rows.length === 0 ? (
              <EmptyState icon={Send} title={TRACKING_TEXT.segmentsTitle} description={TRACKING_TEXT.segmentsEmpty} />
            ) : (
              <div className="scroll-x">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">{TRACKING_TEXT.columns.segment}</th>
                      <th scope="col" className="cell-num">{TRACKING_TEXT.columns.sent}</th>
                      <th scope="col" className="cell-num">{TRACKING_TEXT.columns.replied}</th>
                      <th scope="col" className="cell-num">{TRACKING_TEXT.columns.bounced}</th>
                      <th scope="col" className="cell-num">{TRACKING_TEXT.columns.complaints}</th>
                      <th scope="col">{TRACKING_TEXT.columns.state}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {screen.segments.rows.map((segment) => {
                      const label = TRACKING_TEXT.segmentLabel(ACTIVITY_GROUP_LABELS[segment.activityGroup], REGION_LABELS[segment.region])
                      const { figures } = segment
                      return (
                        <tr key={`${segment.activityGroup}-${segment.region}`}>
                          <th scope="row" className="leads-tracking__segment">{label}</th>
                          <td className="cell-num"><Figure value={figures.sent} /></td>
                          <td className="cell-num"><Figure value={figures.replied} whole={figures.sent} /></td>
                          <td className="cell-num"><Figure value={figures.bounced} whole={figures.sent} /></td>
                          <td className="cell-num"><Figure value={figures.complaints} /></td>
                          <td>
                            <SegmentState segment={segment} label={label} />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {screen.segments.lastPage > 1 && (
              <nav className="request-queue-pager" aria-label={TRACKING_TEXT.pager}>
                {place.page > 1 ? <Link href={href({ ...place, page: place.page - 1 })} className="btn-ghost btn-sm">{TRACKING_TEXT.previous}</Link> : <span />}
                <span className="meta">{place.page} / {screen.segments.lastPage}</span>
                {place.page < screen.segments.lastPage ? <Link href={href({ ...place, page: place.page + 1 })} className="btn-ghost btn-sm">{TRACKING_TEXT.next}</Link> : <span />}
              </nav>
            )}
          </section>
        </>
      )}
    </div>
  )
}

/** Automatic or not, why not, and the switch when the figures allow it. */
function SegmentState({ segment, label }: { segment: SegmentRow; label: string }) {
  const automatic = segment.autoSince !== null
  const reason = automatic
    ? TRACKING_TEXT.automaticSince(formatMoment(segment.autoSince as string))
    : segment.trouble
      ? TRACKING_TEXT.troubled[segment.trouble]
      : segment.eligible
        ? TRACKING_TEXT.manual
        : TRACKING_TEXT.notYet(AUTO_MIN_SENT - segment.figures.sent)
  return (
    <div className="leads-segment">
      <span className={automatic ? 'badge badge-success' : 'meta'}>{reason}</span>
      {(automatic || segment.eligible) && (
        <SegmentSwitch activityGroup={segment.activityGroup} region={segment.region} label={label} automatic={automatic} />
      )}
    </div>
  )
}
