import Link from 'next/link'
import { ExternalLink } from 'lucide-react'
import { formatDay, formatMoment } from '@/components/ui'
import type { AuditItem } from '@/lib/leads/audit-list'
import { AUDITS_TEXT as TEXT, MESSAGE_STATUS_LABELS, STANDING_TEXT } from '@/lib/leads/labels'
import { LeadStanding } from './LeadStanding'

/** The audits one under the other: what each holds, and what is missing for an e-mail to come out of it. */
export function AuditList({ items }: { items: readonly AuditItem[] }) {
  return (
    <ul className="request-queue">
      {items.map((item) => (
        <li key={item.leadId} className="request-queue__row">
          <AuditSubject item={item} />
          <AuditVerdict item={item} />
          <div className="request-queue__actions">
            {item.auditUrl && (
              <a className="btn-secondary btn-sm" href={item.auditUrl} target="_blank" rel="noopener noreferrer">
                {TEXT.open} <ExternalLink size={13} aria-hidden="true" />
                <span className="sr-only">{TEXT.openFor(item.companyName)}</span>
              </a>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

function AuditSubject({ item }: { item: AuditItem }) {
  return (
    <div className="request-queue__subject">
      <span className="request-queue__keyword">{item.companyName}{item.town && ` · ${item.town}`}</span>
      <a className="request-queue__link" href={`https://${item.domain}`} target="_blank" rel="noopener noreferrer nofollow">
        {item.domain} <ExternalLink size={13} aria-hidden="true" />
        <span className="sr-only">{STANDING_TEXT.newTab}</span>
      </a>
      <span className="meta">
        {TEXT.madeOn(formatDay(item.auditedAt))}
        {item.state !== 'old' && item.state !== 'launch' && ` · ${item.speed === null ? TEXT.noSpeed : TEXT.speed(item.speed)}`}
      </span>
      {item.viewedAt && <span className="meta">{TEXT.viewed(formatMoment(item.viewedAt))}</span>}
    </div>
  )
}

function summaryOf({ state, gaps }: AuditItem): string {
  if (state === 'launch') return TEXT.offersTitle
  return state === 'behind' ? TEXT.gapsTitle(gaps.length) : TEXT.reasonsTitle(gaps.length)
}

function AuditVerdict({ item }: { item: AuditItem }) {
  const state = TEXT.states[item.state]
  const waits = item.message === 'ready' || item.message === 'validated'
  return (
    <div className="request-queue__verdict">
      <span className={state.cls}>{state.label}</span>
      <LeadStanding standing={item.standing} note={null} />
      {item.note && <p className="request-queue__why">{item.note}</p>}
      {item.gaps.length > 0 && (
        <details className="lead-message__fold">
          <summary>{summaryOf(item)}</summary>
          <ul className="lead-message__findings">
            {item.gaps.map(({ title, detail }) => (
              <li key={title}><strong>{title}</strong> <span className="meta">{detail}</span></li>
            ))}
          </ul>
        </details>
      )}
      <p className="meta">
        {item.message ? `${TEXT.message} : ${MESSAGE_STATUS_LABELS[item.message].label.toLowerCase()}` : TEXT.noMessage}
        {waits && <>{' · '}<Link className="lead-audit__queue" href="/leads/envois">{TEXT.openQueue}</Link></>}
      </p>
    </div>
  )
}
