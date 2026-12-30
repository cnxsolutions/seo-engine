// ─────────────────────────────────────────────────────────────────────────────
// The state of the prospecting e-mails — MAIL-5, MAIL-6, R10
// ─────────────────────────────────────────────────────────────────────────────
//
// Whether anything can leave today and why not (a missing setting, a pause and
// its reason), the day's count under its cap, and the two rates that pause the
// sending on their own. Server side; only the switch is a client component.

import { MailCheck, MailWarning, Send, ShieldAlert } from 'lucide-react'
import { formatMoment, Notice, StatTile } from '@/components/ui'
import { LEADS_TEXT, PAUSE_REASON_TEXT, SENDING_OFF_TEXT, SENDING_TEXT } from '@/lib/leads/labels'
import type { SendingState } from '@/lib/leads/send'
import { passLabel } from '@/lib/schedule/labels'
import { AGENDA } from '@/src/core/domain/schedule/agenda'
import { nthPass } from '@/src/core/domain/schedule/passes'
import { SendingSwitch } from './SendingSwitch'

/** Whether anything leaves today, the day's count, and the rates of R10. */
export function SendingPanel({ state, now }: { state: SendingState; now: Date }) {
  return (
    <section className="leads-sending" aria-label={SENDING_TEXT.todayLabel}>
      <SendingNotice state={state} now={now} />
      <div className="stats-grid">
        <StatTile label={SENDING_TEXT.todayLabel} value={`${state.sentToday} / ${state.cap}`} icon={Send} hint={SENDING_TEXT.todayHint(state.cap)} />
        <StatTile label={SENDING_TEXT.windowSent} value={state.window.sent} icon={MailCheck} hint={SENDING_TEXT.windowSentHint(state.window.replied)} />
        <StatTile label={SENDING_TEXT.windowBounced} value={state.window.bounced} icon={MailWarning} hint={SENDING_TEXT.windowBouncedHint} />
        <StatTile label={SENDING_TEXT.windowComplained} value={state.window.complained} icon={ShieldAlert} hint={SENDING_TEXT.windowComplainedHint} />
      </div>
    </section>
  )
}

function SendingNotice({ state, now }: { state: SendingState; now: Date }) {
  const settings = { label: LEADS_TEXT.settingsAction, href: '/parametres' }
  if (state.off && state.off.reason !== 'paused') {
    const text = SENDING_OFF_TEXT[state.off.reason]
    return <Notice tone="warning" title={text.title} body={state.off.detail ? `${text.body} (${state.off.detail})` : text.body} action={text.settings ? settings : undefined} />
  }
  if (state.pause) {
    return (
      <Notice tone={state.pause.reason === 'manual' ? 'info' : 'critical'} title={SENDING_OFF_TEXT.paused.title} body={`${PAUSE_REASON_TEXT[state.pause.reason]}, le ${formatMoment(state.pause.startedAt)}. ${SENDING_OFF_TEXT.paused.body}`}>
        <SendingSwitch paused />
      </Notice>
    )
  }
  return (
    <Notice tone="good" title={SENDING_TEXT.onTitle} body={`${SENDING_TEXT.onBody} ${SENDING_TEXT.nextSending(passLabel(nthPass(AGENDA.sending, 1, now), now))}`}>
      <SendingSwitch paused={false} />
    </Notice>
  )
}
