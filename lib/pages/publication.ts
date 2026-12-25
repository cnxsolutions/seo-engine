// ─────────────────────────────────────────────────────────────────────────────
// What became of a page sent to the site, in words (U4)
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────
//
// POST /api/publish/generation answers with the words of the connectors. The
// operator reads these ones, made from the same reasons as the list.

import type { RefusalKind } from '@/lib/types'
import { readRefusal, shortPage, type Refusal } from './refusal'
import type { Landing } from './state'

export interface Sent {
  tone: 'good' | 'warning' | 'critical'
  title: string
  body: string
}

/** What the route answers (app/api/publish/generation/route.ts), as far as the operator is concerned. */
interface Answer {
  live?: boolean
  error?: string
  refusal?: RefusalKind
  rejected?: { reasons: string[] }
  /** The site has the page, whatever failed afterwards. */
  written?: boolean
}

export function sentLabel(status: number, answer: Answer, landing: Landing): Sent {
  if (status === 200) {
    if (answer.live) return { tone: 'good', title: 'Page publiée', body: 'Vos visiteurs la voient dès maintenant.' }
    return landing === 'draft'
      ? { tone: 'good', title: 'Page enregistrée en brouillon sur le site', body: 'Publiez-la depuis l’administration du site.' }
      : { tone: 'warning', title: 'Page envoyée au site', body: 'Les visiteurs la verront quand le site se sera mis à jour.' }
  }
  if (answer.written) return { tone: 'warning', title: 'La page est sur le site, mais la suite a échoué', body: 'Vérifiez-la sur le site avant de recommencer : un second envoi pourrait la créer en double.' }
  if (answer.rejected) return { tone: 'critical', title: 'Page refusée au contrôle', body: reasonsText(readRefusal(answer.rejected.reasons.join(' | '), null)) }
  if (status === 409) return { tone: 'warning', title: 'Cette page n’attend plus d’être publiée', body: 'Elle est déjà partie, ou elle a été refusée entre-temps. La liste est à jour.' }

  const refusal = readRefusal(answer.error ?? null, answer.refusal ?? null)
  const known = answer.refusal || refusal.cause !== 'breakdown'
  return { tone: 'critical', title: 'Page non publiée', body: known ? reasonsText(refusal) : 'Le site n’a pas répondu comme prévu. Réessayez dans un instant.' }
}

/** « Son titre est presque le même que celui d’une page du site (/devis). Le texte est trop court. » */
export const reasonsText = ({ reasons }: Refusal): string =>
  reasons.map(({ text, page }) => `${text.charAt(0).toUpperCase()}${text.slice(1)}${page ? ` (${shortPage(page)})` : ''}.`).join(' ')
