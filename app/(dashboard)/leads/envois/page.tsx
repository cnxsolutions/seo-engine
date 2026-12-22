// ─────────────────────────────────────────────────────────────────────────────
// Prospection — the e-mails: the validation queue, and the state of the sending
// docs/cadrage-leads.md MAIL-4 to MAIL-8 (P5), docs/design.md § 9.7
// ─────────────────────────────────────────────────────────────────────────────
//
// Opens on what waits for the operator (« À valider »), best score first; the
// views live in the URL. Above the queue, whether anything can leave today and
// why not, the day's count under its cap, and the rates that would pause it.

import Link from 'next/link'
import { ArrowLeft, ChartLine, Inbox, Send } from 'lucide-react'
import { MessageQueue } from '@/components/leads/MessageQueue'
import { SendingPanel } from '@/components/leads/SendingPanel'
import { EmptyState, Notice, PageHeader } from '@/components/ui'
import { LEADS_TEXT, SENDING_TEXT } from '@/lib/leads/labels'
import { QUEUE_VIEWS, readMessageQueue, type QueuePage, type QueueView } from '@/lib/leads/messages'
import { readSendingState, type SendingState } from '@/lib/leads/send'
import { readPageNumber } from '@/lib/page-number'
import '../leads.css'

export const dynamic = 'force-dynamic'

const BASE = '/leads/envois'

/** `?vue=` in French, the default view without it. */
const VIEW_PARAMS: Readonly<Record<QueueView, string | null>> = { ready: null, validated: 'valides', sent: 'envoyes' }

function readView(raw: string | string[] | undefined): QueueView {
  const value = Array.isArray(raw) ? raw[0] : raw
  return QUEUE_VIEWS.find((view) => VIEW_PARAMS[view] === value) ?? 'ready'
}

function viewHref(view: QueueView, page = 1): string {
  const params = new URLSearchParams()
  const vue = VIEW_PARAMS[view]
  if (vue) params.set('vue', vue)
  if (page > 1) params.set('page', String(page))
  const query = params.toString()
  return query ? `${BASE}?${query}` : BASE
}

async function readScreen(view: QueueView, page: number): Promise<{ queue: QueuePage; state: SendingState } | null> {
  try {
    const [queue, state] = await Promise.all([readMessageQueue(view, page), readSendingState()])
    return { queue, state }
  } catch (error) {
    console.warn('[leads] file des e-mails illisible :', error instanceof Error ? error.message : error)
    return null
  }
}

export default async function LeadMessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams
  const view = readView(params.vue)
  const page = readPageNumber(params.page)
  const screen = await readScreen(view, page)

  return (
    <div className="leads">
      <PageHeader icon={Send} badge={SENDING_TEXT.eyebrow} title={SENDING_TEXT.title} subtitle={SENDING_TEXT.subtitle} />
      <div className="leads__links">
        <Link href="/leads" className="btn-ghost btn-sm">
          <ArrowLeft size={13} aria-hidden="true" /> {SENDING_TEXT.backToLeads}
        </Link>
        <Link href="/leads/suivi" className="btn-ghost btn-sm">
          <ChartLine size={13} aria-hidden="true" /> {SENDING_TEXT.openTracking}
        </Link>
      </div>

      {screen === null ? (
        <Notice tone="critical" title={LEADS_TEXT.unreadableTitle} body={LEADS_TEXT.unreadableBody} />
      ) : (
        <>
          <SendingPanel state={screen.state} />

          <section aria-label={SENDING_TEXT.viewsLabel}>
            <nav className="request-queue-views" aria-label={SENDING_TEXT.viewsLabel}>
              {QUEUE_VIEWS.map((item) => (
                <Link
                  key={item}
                  href={viewHref(item)}
                  className={`request-queue-views__item${item === view ? ' request-queue-views__item--active' : ''}`}
                  aria-current={item === view ? 'page' : undefined}
                >
                  {SENDING_TEXT.views[item]}
                  <span className="request-queue-views__count">{screen.queue.counts[item]}</span>
                </Link>
              ))}
            </nav>
          </section>

          {screen.queue.items.length === 0 ? (
            <EmptyState icon={Inbox} title={SENDING_TEXT.views[view]} description={SENDING_TEXT.empty[view]} />
          ) : (
            <MessageQueue items={screen.queue.items} />
          )}

          {screen.queue.lastPage > 1 && (
            <nav className="request-queue-pager" aria-label={SENDING_TEXT.pager}>
              {page > 1 ? <Link href={viewHref(view, page - 1)} className="btn-ghost btn-sm">{SENDING_TEXT.previous}</Link> : <span />}
              <span className="meta">{page} / {screen.queue.lastPage}</span>
              {page < screen.queue.lastPage ? <Link href={viewHref(view, page + 1)} className="btn-ghost btn-sm">{SENDING_TEXT.next}</Link> : <span />}
            </nav>
          )}
        </>
      )}
    </div>
  )
}
