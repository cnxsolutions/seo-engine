'use client'

// ─────────────────────────────────────────────────────────────────────────────
// The validation queue of the prospecting e-mails — MAIL-4, MAIL-8
// docs/design.md § 9.7, on the model of the requests' queue (§ 9.5)
// ─────────────────────────────────────────────────────────────────────────────
//
// The page reads the rows (server side); this component acts on them. Each
// e-mail shows the company, its site and how sure we are it is theirs (R5), its
// place on Google Maps and its first competitor (P9a), what that one has more
// and the e-mail exactly as it will look, folded. Its gestures:
// [Valider] [Corriger] [Écarter…] while it waits; once sent,
// [A répondu], then [Devenu client] — which opens the new site's form, filled
// with what the prospect already told (SUIV-4) — or [A refusé]. A gesture
// hides the row at once; a refusal brings it back with the server's own words.

import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { Ban, Check, ExternalLink, Handshake, MailCheck, PenLine, ThumbsDown } from 'lucide-react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { LeadStanding } from '@/components/leads/LeadStanding'
import { Button, formatDay, formatMoment } from '@/components/ui'
import { useScreenRefresh } from '@/components/use-screen-refresh'
import { MESSAGE_STATUS_LABELS, OUTCOME_LABELS, SENDING_TEXT, SITE_CLASS_LABELS, STANDING_TEXT } from '@/lib/leads/labels'
import type { QueueMessage } from '@/lib/leads/messages'
import { CORRECTION_CHARS } from '@/src/core/domain/leads/sending'
import { rowState, shownRows, type ClickedRows } from './clicked-rows'

type Gesture = 'validate' | 'discard' | 'replied' | 'client' | 'declined'

/** Ready, but waiting for its site: nothing to validate (P9g). */
const BLOCKED_STATUS = { label: SENDING_TEXT.blockedStatus, cls: 'badge badge-warning' }

interface Correcting {
  item: QueueMessage
  companyLabel: string
  subjectLabel: string
}

export function MessageQueue({ items }: { items: QueueMessage[] }) {
  const router = useRouter()
  const { refresh } = useScreenRefresh()
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [clicked, setClicked] = useState<ClickedRows>(new Map())
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})

  const [discarding, setDiscarding] = useState<QueueMessage | null>(null)
  const [correcting, setCorrecting] = useState<Correcting | null>(null)
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [dialogBusy, setDialogBusy] = useState(false)
  const companyId = useId()
  const subjectId = useId()

  async function send(item: QueueMessage, body: Record<string, string | null>): Promise<string | null> {
    try {
      const response = await fetch(`/api/leads/messages/${item.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (response.ok) return null
      const answer = (await response.json().catch(() => ({}))) as { error?: string }
      if (response.status === 409) refresh()
      return answer.error ?? SENDING_TEXT.failed
    } catch {
      return SENDING_TEXT.failed
    }
  }

  function hide(item: QueueMessage, on: boolean) {
    setClicked((current) => {
      const next = new Map(current)
      if (on) next.set(item.id, rowState(item))
      else next.delete(item.id)
      return next
    })
  }

  /** True when the server took the gesture. */
  async function act(item: QueueMessage, gesture: Gesture): Promise<boolean> {
    setPendingId(item.id)
    setRowErrors((errors) => ({ ...errors, [item.id]: '' }))
    hide(item, true)
    const error = await send(item, { action: gesture })
    setPendingId(null)
    if (error) {
      hide(item, false)
      setRowErrors((errors) => ({ ...errors, [item.id]: error }))
    }
    refresh()
    return error === null
  }

  async function confirmDialog(item: QueueMessage, body: Record<string, string | null>, close: () => void) {
    setDialogBusy(true)
    setDialogError(null)
    const error = await send(item, body)
    setDialogBusy(false)
    if (error) return setDialogError(error)
    close()
    hide(item, true)
    refresh()
  }

  return (
    <>
      <ul className="request-queue">
        {shownRows(items, clicked).map((item) => {
          const name = item.companyLabel ?? item.companyName
          const blocked = item.blockedNote !== null
          const status = item.outcome ? OUTCOME_LABELS[item.outcome] : blocked ? BLOCKED_STATUS : MESSAGE_STATUS_LABELS[item.status]
          const error = rowErrors[item.id]
          return (
            <li key={item.id} className="request-queue__row lead-message">
              <div className="request-queue__subject">
                <span className="request-queue__site">{SENDING_TEXT.step[item.step]}</span>
                <span className="request-queue__keyword">
                  {name}
                  {item.town && <span className="meta"> · {item.town}</span>}
                </span>
                {item.domain && (
                  <a className="request-queue__link" href={`https://${item.domain}`} target="_blank" rel="noopener noreferrer nofollow">
                    {item.domain} <ExternalLink size={13} aria-hidden="true" />
                    <span className="sr-only"> (s’ouvre dans un nouvel onglet)</span>
                  </a>
                )}
                <span className="meta">
                  {item.match ? SENDING_TEXT.match[item.match] : null}
                  {item.siteClass && ` · ${SITE_CLASS_LABELS[item.siteClass]}`}
                  {` · ${SENDING_TEXT.score(item.score)}`}
                  {item.step === 1 && item.status === 'ready' && ` · ${SENDING_TEXT.contactUntil(formatDay(item.contactUntil))}`}
                </span>
                {item.email && (
                  <span className="meta lead-message__address">
                    {item.email}
                    {item.emailPage && (
                      <>
                        {' · '}
                        <a href={item.emailPage} target="_blank" rel="noopener noreferrer nofollow">{SENDING_TEXT.addressFoundOn} {shortPage(item.emailPage)}</a>
                      </>
                    )}
                  </span>
                )}
              </div>

              <div className="request-queue__verdict">
                <span className={status.cls}>{status.label}</span>
                {item.validatedAt && item.status !== 'sent' && (
                  <span className="meta">
                    {SENDING_TEXT.validatedOn(formatMoment(item.validatedAt))}
                    {item.validatedBy === 'segment' && `, ${SENDING_TEXT.validatedBySegment}`}
                  </span>
                )}
                {item.sentAt && <span className="meta">{SENDING_TEXT.sentOn(formatMoment(item.sentAt))}</span>}
                {item.outcome && item.outcomeAt && (
                  <span className="meta">{SENDING_TEXT.outcomeOn(OUTCOME_LABELS[item.outcome].label, formatMoment(item.outcomeAt))}</span>
                )}
                {item.status === 'sent' && item.auditViewedAt && (
                  <span className="meta">{SENDING_TEXT.auditViewedOn(formatMoment(item.auditViewedAt))}</span>
                )}
                {item.error && <p className="request-queue__why">{item.error}</p>}

                {blocked && <p className="request-queue__why">{item.blockedNote}</p>}

                {!blocked && <LeadStanding standing={item.standing} note={item.standingNote} />}

                {!blocked && item.auditUrl && (
                  <p>
                    <a className="request-queue__link" href={item.auditUrl} target="_blank" rel="noopener noreferrer">
                      {SENDING_TEXT.auditOpen} <ExternalLink size={13} aria-hidden="true" />
                      <span className="sr-only">{STANDING_TEXT.newTab}</span>
                    </a>
                  </p>
                )}

                {!blocked && (
                  <details className="lead-message__fold">
                    <summary>{item.launch ? SENDING_TEXT.offersTitle : SENDING_TEXT.gapsTitle}</summary>
                    {item.gaps?.length === 0 ? (
                      <p className="meta">{SENDING_TEXT.noGap}</p>
                    ) : item.gaps ? (
                      <ul className="lead-message__findings">
                        {item.gaps.map((gap) => (
                          <li key={gap.title}>
                            <strong>{gap.title}</strong> <span className="meta">{gap.detail}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="request-queue__why">{SENDING_TEXT.auditMissing}</p>
                    )}
                  </details>
                )}

                {item.preview ? (
                  <details className="lead-message__fold">
                    <summary>{SENDING_TEXT.previewTitle}</summary>
                    <p className="lead-message__subject">
                      <span className="field-label">{SENDING_TEXT.subjectLabel}</span> {item.preview.subject}
                    </p>
                    {/* Sandboxed: no script; its links open in another tab, « Ne plus recevoir » opens nothing (previewHtml). */}
                    <iframe className="lead-message__preview" title={SENDING_TEXT.previewLabel(name)} sandbox="allow-popups allow-popups-to-escape-sandbox" loading="lazy" srcDoc={item.preview.html} />
                  </details>
                ) : (
                  item.previewError && <p className="request-queue__why request-queue__error">{SENDING_TEXT.cannotPreview(item.previewError)}</p>
                )}
              </div>

              <div className="request-queue__actions" role="group" aria-label={SENDING_TEXT.actionsLabel(name)}>
                {item.status === 'ready' && !blocked && (
                  <>
                    <Button
                      size="sm"
                      icon={Check}
                      loading={pendingId === item.id}
                      disabled={item.previewError !== null || (pendingId !== null && pendingId !== item.id)}
                      title={SENDING_TEXT.actionHints.validate}
                      onClick={() => act(item, 'validate')}
                    >
                      {SENDING_TEXT.actions.validate}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={PenLine}
                      disabled={item.previewError !== null || pendingId !== null}
                      title={SENDING_TEXT.actionHints.correct}
                      onClick={() => {
                        setDialogError(null)
                        setCorrecting({ item, companyLabel: item.companyLabel ?? '', subjectLabel: item.subjectLabel ?? '' })
                      }}
                    >
                      {SENDING_TEXT.actions.correct}
                    </Button>
                  </>
                )}
                {(item.status === 'ready' || item.status === 'validated') && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pendingId !== null}
                    title={SENDING_TEXT.actionHints.discard}
                    onClick={() => {
                      setDialogError(null)
                      setDiscarding(item)
                    }}
                  >
                    {SENDING_TEXT.actions.discard}
                  </Button>
                )}
                {item.status === 'sent' && item.outcome === null && (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={MailCheck}
                    loading={pendingId === item.id}
                    disabled={pendingId !== null && pendingId !== item.id}
                    title={SENDING_TEXT.actionHints.replied}
                    onClick={() => act(item, 'replied')}
                  >
                    {SENDING_TEXT.actions.replied}
                  </Button>
                )}
                {item.status === 'sent' && (item.outcome === null || item.outcome === 'replied') && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Handshake}
                      disabled={pendingId !== null}
                      title={SENDING_TEXT.actionHints.client}
                      onClick={async () => {
                        if (await act(item, 'client')) router.push(newSiteHref(item))
                      }}
                    >
                      {SENDING_TEXT.actions.client}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={ThumbsDown}
                      disabled={pendingId !== null}
                      title={SENDING_TEXT.actionHints.declined}
                      onClick={() => act(item, 'declined')}
                    >
                      {SENDING_TEXT.actions.declined}
                    </Button>
                  </>
                )}
                <p className="request-queue__feedback" aria-live="polite">
                  {error && <span className="request-queue__error">{error}</span>}
                </p>
              </div>
            </li>
          )
        })}
      </ul>

      <ConfirmDialog
        open={discarding !== null}
        title={SENDING_TEXT.discardTitle}
        subject={discarding ? (discarding.companyLabel ?? discarding.companyName) : undefined}
        confirmLabel={SENDING_TEXT.discardConfirm}
        confirmIcon={Ban}
        tone="danger"
        busy={dialogBusy}
        error={dialogError}
        errorTitle="Non écarté"
        onConfirm={() => discarding && confirmDialog(discarding, { action: 'discard' }, () => setDiscarding(null))}
        onClose={() => setDiscarding(null)}
      >
        <p>{SENDING_TEXT.discardBody}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={correcting !== null}
        title={SENDING_TEXT.correctTitle}
        subject={correcting?.item.companyName}
        confirmLabel={SENDING_TEXT.correctConfirm}
        confirmIcon={Check}
        tone="primary"
        busy={dialogBusy}
        error={dialogError}
        errorTitle="Non validé"
        onConfirm={() =>
          correcting &&
          confirmDialog(
            correcting.item,
            { action: 'validate', companyLabel: correcting.companyLabel, subjectLabel: correcting.subjectLabel },
            () => setCorrecting(null),
          )
        }
        onClose={() => setCorrecting(null)}
      >
        {correcting && (
          <div className="lead-message__form">
            <label htmlFor={companyId} className="lead-message__field">
              <span className="field-label">{SENDING_TEXT.correctCompany}</span>
              <input
                id={companyId}
                className="input"
                maxLength={CORRECTION_CHARS.company}
                value={correcting.companyLabel}
                onChange={(event) => setCorrecting({ ...correcting, companyLabel: event.target.value })}
              />
              <span className="meta">{SENDING_TEXT.correctCompanyHint(correcting.item.companyName)}</span>
            </label>
            <label htmlFor={subjectId} className="lead-message__field">
              <span className="field-label">{SENDING_TEXT.correctSubject}</span>
              <input
                id={subjectId}
                className="input"
                maxLength={CORRECTION_CHARS.subject}
                value={correcting.subjectLabel}
                placeholder={correcting.item.preview?.subject}
                onChange={(event) => setCorrecting({ ...correcting, subjectLabel: event.target.value })}
              />
              <span className="meta">{SENDING_TEXT.correctSubjectHint}</span>
            </label>
          </div>
        )}
      </ConfirmDialog>
    </>
  )
}

/** SUIV-4: the new site's form, filled with what the prospect already told. */
function newSiteHref(item: QueueMessage): string {
  const known: Record<string, string> = { nom: item.companyLabel ?? item.companyName }
  if (item.domain) known.url = `https://${item.domain}`
  if (item.town) known.ville = item.town
  if (item.activity) known.activite = item.activity
  return `/sites/new?${new URLSearchParams(known).toString()}`
}

/** `https://www.site.fr/contact` → `/contact`: the page, the site is shown above. */
function shortPage(url: string): string {
  try {
    const { pathname } = new URL(url)
    return pathname === '/' ? 'l’accueil' : pathname
  } catch {
    return url
  }
}
