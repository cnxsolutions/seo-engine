import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AuthShell } from '@/components/AuthShell'
import { Button, Notice } from '@/components/ui'
import { unsubscribeState } from '@/lib/leads/audit-pages'
import { UNSUBSCRIBE_TEXT as TEXT } from '@/lib/leads/audit-text'
import { LEADS_PRIVACY_PATH } from '@/lib/leads/gate'

export const metadata: Metadata = { title: { absolute: 'Ne plus recevoir nos messages · CNX Solutions' } }
export const dynamic = 'force-dynamic'

/**
 * /desinscription/[token] — the link at the foot of every prospecting e-mail
 * (MAIL-3). Public on the prospecting name only (lib/leads/gate.ts).
 *
 * Opening it changes nothing — link scanners open every link of an e-mail.
 * The button posts to /api/leads/desinscription/[token], which comes back here.
 * A plain form: no script. There is no way back: an opposition is for good.
 */
export default async function ProspectUnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const state = await unsubscribeState(token)
  if (!state) notFound()

  if (state.done) {
    return (
      <AuthShell eyebrow={TEXT.eyebrow} title={TEXT.titleDone} privacyHref={LEADS_PRIVACY_PATH}>
        <Notice tone="good" title={TEXT.titleDone} body={TEXT.introDone} inline />
      </AuthShell>
    )
  }

  return (
    <AuthShell eyebrow={TEXT.eyebrow} title={TEXT.title} intro={TEXT.intro(state.maskedEmail)} privacyHref={LEADS_PRIVACY_PATH}>
      <form method="post" action={`/api/leads/desinscription/${encodeURIComponent(token)}`} className="auth-form">
        <input type="hidden" name="choix" value="desinscrire" />
        <Button type="submit" variant="primary" size="lg" fullWidth>{TEXT.button}</Button>
        <p className="auth-form__sent">{TEXT.definitive}</p>
      </form>
    </AuthShell>
  )
}
