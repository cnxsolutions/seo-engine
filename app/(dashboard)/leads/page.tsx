// ─────────────────────────────────────────────────────────────────────────────
// Prospection — the back-office of the prospecting module
// docs/cadrage-leads.md § 4.5 (P1: the daily collection; P2: the domains; P3: the prospects; P4: the audits; P5: the e-mails, on /leads/envois)
// ─────────────────────────────────────────────────────────────────────────────
//
// `/` of leads.<domaine> lands here (proxy.ts, lib/leads/gate.ts), behind the
// operator's gate like every other screen of the console.

import Link from 'next/link'
import { BadgeCheck, Building2, CalendarDays, ChartLine, ClipboardCheck, Clock, Globe, Mail, MailX, Radar, ScanSearch, Send, Users } from 'lucide-react'
import { ScheduleList } from '@/components/ScheduleList'
import { EmptyState, formatDay, formatDayLong, Notice, PageHeader, StatTile } from '@/components/ui'
import { COLLECTION_SOURCE_LABELS, COLLECTION_STATUS_LABELS, LEADS_TEXT, SENDING_TEXT, TRACKING_TEXT } from '@/lib/leads/labels'
import { excludedDetail, excludedTotal, loadLeadsOverview, type LeadsOverview } from '@/lib/leads/overview'
import { readScheduleState } from '@/lib/schedule/read'
import { PROSPECTING_TASKS, scheduleLines, type ScheduleState } from '@/lib/schedule/tasks'
import './leads.css'

export const dynamic = 'force-dynamic'

interface Screen {
  overview: LeadsOverview
  schedule: ScheduleState
}

async function readScreen(now: Date): Promise<Screen | null> {
  try {
    const [overview, schedule] = await Promise.all([loadLeadsOverview(), readScheduleState(now)])
    return { overview, schedule }
  } catch (error) {
    console.warn('[leads] prospection illisible :', error instanceof Error ? error.message : error)
    return null
  }
}

export default async function LeadsPage() {
  const now = new Date()
  const screen = await readScreen(now)
  const overview = screen?.overview

  return (
    <div className="leads">
      <PageHeader icon={Radar} badge={LEADS_TEXT.eyebrow} title={LEADS_TEXT.title} subtitle={LEADS_TEXT.subtitle} />

      {!screen || !overview ? (
        <Notice tone="critical" title={LEADS_TEXT.unreadableTitle} body={LEADS_TEXT.unreadableBody} />
      ) : (
        <>
          <CollectionNotice state={overview.state} />

          <Notice
            tone={overview.messages.ready > 0 ? 'info' : 'good'}
            icon={Send}
            title={SENDING_TEXT.title}
            body={SENDING_TEXT.queueSummary(overview.messages)}
            action={{ label: SENDING_TEXT.openQueue(overview.messages.ready), href: '/leads/envois' }}
          />
          <section aria-labelledby="h-horaires">
            <h2 id="h-horaires" className="section-title">{LEADS_TEXT.scheduleTitle}</h2>
            <p className="section-subtitle">{LEADS_TEXT.scheduleSubtitle}</p>
            <ScheduleList lines={scheduleLines(PROSPECTING_TASKS, screen.schedule, now)} />
          </section>
          <div className="leads__links">
            <Link href="/leads/suivi" className="btn-ghost btn-sm">
              <ChartLine size={13} aria-hidden="true" /> {TRACKING_TEXT.openTracking}
            </Link>
            <Link href="/horaires" className="btn-ghost btn-sm">
              <Clock size={13} aria-hidden="true" /> {LEADS_TEXT.allSchedules}
            </Link>
          </div>

          <div className="stats-grid">
            <StatTile label={LEADS_TEXT.keptTotal} value={overview.keptTotal} icon={Building2} hint={LEADS_TEXT.keptTotalHint} />
            <StatTile
              label={LEADS_TEXT.lastDay}
              value={overview.lastCompaniesDay ? formatDayLong(overview.lastCompaniesDay) : '—'}
              icon={CalendarDays}
            />
            <StatTile
              label={LEADS_TEXT.domainsFound}
              value={overview.domains.found}
              icon={Globe}
              hint={LEADS_TEXT.domainsFoundHint(overview.domains.checkedCompanies)}
            />
            <StatTile label={LEADS_TEXT.domainsWithSite} value={overview.domains.withSite} icon={Globe} hint={LEADS_TEXT.domainsWithSiteHint} />
          </div>

          <div className="stats-grid">
            <StatTile label={LEADS_TEXT.sitesRead} value={overview.prospects.sitesRead} icon={ScanSearch} hint={LEADS_TEXT.sitesReadHint} />
            <StatTile label={LEADS_TEXT.prospects} value={overview.prospects.prospects} icon={Users} hint={LEADS_TEXT.prospectsHint} />
            <StatTile
              label={LEADS_TEXT.prospectsProven}
              value={overview.prospects.proven}
              icon={BadgeCheck}
              hint={LEADS_TEXT.prospectsProvenHint}
            />
            <StatTile
              label={LEADS_TEXT.prospectsWithEmail}
              value={overview.prospects.withEmail}
              icon={Mail}
              hint={LEADS_TEXT.prospectsWithEmailHint(overview.prospects.withEmail, overview.prospects.prospects)}
            />
          </div>

          <div className="stats-grid">
            <StatTile label={LEADS_TEXT.audits} value={overview.prospects.audits} icon={ClipboardCheck} hint={LEADS_TEXT.auditsHint} />
            <StatTile label={LEADS_TEXT.opposed} value={overview.prospects.opposed} icon={MailX} hint={LEADS_TEXT.opposedHint} />
          </div>

          {overview.collections.length === 0 ? (
            <EmptyState icon={Radar} title={LEADS_TEXT.emptyTitle} description={LEADS_TEXT.emptyBody} />
          ) : (
            <section aria-labelledby="h-collectes">
              <h2 id="h-collectes" className="section-title">{LEADS_TEXT.collectionsTitle}</h2>
              <p className="section-subtitle">{LEADS_TEXT.collectionsSubtitle}</p>
              <div className="scroll-x">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">{LEADS_TEXT.columns.day}</th>
                      <th scope="col">{LEADS_TEXT.columns.source}</th>
                      <th scope="col" className="cell-num">{LEADS_TEXT.columns.read}</th>
                      <th scope="col" className="cell-num">{LEADS_TEXT.columns.kept}</th>
                      <th scope="col">{LEADS_TEXT.columns.excluded}</th>
                      <th scope="col">{LEADS_TEXT.columns.status}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.collections.map((collection) => {
                      const status = COLLECTION_STATUS_LABELS[collection.status]
                      const detail = excludedDetail(collection.excluded)
                      return (
                        <tr key={`${collection.source}-${collection.day}`}>
                          <td>{formatDay(collection.day)}</td>
                          <td>{COLLECTION_SOURCE_LABELS[collection.source]}{collection.department && ` (${collection.department})`}</td>
                          <td className="cell-num">{collection.readCount}</td>
                          <td className="cell-num">{collection.keptCount}</td>
                          <td>
                            <span className="cell-num">{excludedTotal(collection.excluded)}</span>
                            <span className="meta leads__excluded">{detail ?? LEADS_TEXT.noneExcluded}</span>
                          </td>
                          <td>
                            <span className={status.cls}>{status.label}</span>
                            {collection.errorMessage && <span className="meta leads__error">{collection.errorMessage}</span>}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}

function CollectionNotice({ state }: { state: LeadsOverview['state'] }) {
  const settings = { label: LEADS_TEXT.settingsAction, href: '/parametres' }
  if (state === 'off') return <Notice tone="info" title={LEADS_TEXT.offTitle} body={LEADS_TEXT.offBody} action={settings} />
  if (state === 'no_key') return <Notice tone="warning" title={LEADS_TEXT.noKeyTitle} body={LEADS_TEXT.noKeyBody} action={settings} />
  return null
}
