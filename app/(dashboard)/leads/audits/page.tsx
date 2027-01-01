// ─────────────────────────────────────────────────────────────────────────────
// Prospection — the audits, with or without an e-mail
// docs/cadrage-leads.md § P9h, docs/design.md § 9.7
// ─────────────────────────────────────────────────────────────────────────────

import Link from 'next/link'
import { ClipboardCheck } from 'lucide-react'
import { AuditList } from '@/components/leads/AuditList'
import { LinkPending } from '@/components/LinkPending'
import { EmptyState, Notice, PageHeader } from '@/components/ui'
import { AUDIT_VIEWS, readAuditPage, type AuditPage, type AuditView } from '@/lib/leads/audit-list'
import { AUDITS_TEXT, LEADS_TEXT } from '@/lib/leads/labels'
import { readPageNumber } from '@/lib/page-number'

export const dynamic = 'force-dynamic'

const BASE = '/leads/audits'

/** `?vue=` in French, the default view without it. */
const VIEW_PARAMS: Readonly<Record<AuditView, string | null>> = { new: null, behind: 'concurrent', shops: 'boutiques', launch: 'preparation', old: 'anciens' }

function readView(raw: string | string[] | undefined): AuditView {
  const value = Array.isArray(raw) ? raw[0] : raw
  return AUDIT_VIEWS.find((view) => VIEW_PARAMS[view] === value) ?? 'new'
}

function viewHref(view: AuditView, page = 1): string {
  const params = new URLSearchParams()
  const vue = VIEW_PARAMS[view]
  if (vue) params.set('vue', vue)
  if (page > 1) params.set('page', String(page))
  const query = params.toString()
  return query ? `${BASE}?${query}` : BASE
}

async function readScreen(view: AuditView, page: number): Promise<AuditPage | null> {
  try {
    return await readAuditPage(view, page)
  } catch (error) {
    console.warn('[leads] audits illisibles :', error instanceof Error ? error.message : error)
    return null
  }
}

export default async function LeadAuditsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams
  const view = readView(params.vue)
  const page = readPageNumber(params.page)
  const screen = await readScreen(view, page)

  return (
    <div className="leads">
      <PageHeader icon={ClipboardCheck} badge={LEADS_TEXT.eyebrow} title={AUDITS_TEXT.title} subtitle={AUDITS_TEXT.subtitle} />
      {screen === null ? (
        <Notice tone="critical" title={LEADS_TEXT.unreadableTitle} body={LEADS_TEXT.unreadableBody} />
      ) : (
        <>
          <nav className="request-queue-views" aria-label={AUDITS_TEXT.viewsLabel}>
            {AUDIT_VIEWS.map((item) => (
              <Link
                key={item}
                href={viewHref(item)}
                className={`request-queue-views__item${item === view ? ' request-queue-views__item--active' : ''}`}
                aria-current={item === view ? 'page' : undefined}
              >
                {AUDITS_TEXT.views[item]}
                <span className="request-queue-views__count">{screen.counts[item]}</span>
                <LinkPending />
              </Link>
            ))}
          </nav>

          {screen.items.length === 0 ? (
            <EmptyState icon={ClipboardCheck} title={AUDITS_TEXT.views[view]} description={AUDITS_TEXT.empty[view]} />
          ) : (
            <AuditList items={screen.items} />
          )}

          {screen.lastPage > 1 && (
            <nav className="request-queue-pager" aria-label={AUDITS_TEXT.pager}>
              {page > 1 ? <Link href={viewHref(view, page - 1)} className="btn-ghost btn-sm">{AUDITS_TEXT.previous} <LinkPending /></Link> : <span />}
              <span className="meta">{page} / {screen.lastPage}</span>
              {page < screen.lastPage ? <Link href={viewHref(view, page + 1)} className="btn-ghost btn-sm">{AUDITS_TEXT.next} <LinkPending /></Link> : <span />}
            </nav>
          )}
        </>
      )}
    </div>
  )
}
