// One sentence for the outcome of an index check — the button's answer.
// Kept apart from describe.ts: a client component imports it, and this module
// must not pull a database client into the browser bundle.

import type { InspectionFailure } from '@/lib/google/url-inspection'
import type { IndexCheckReport } from './check'

const STOP_REASONS: Record<InspectionFailure, string> = {
  quota: 'Google n’en vérifie pas plus aujourd’hui, la suite passera demain',
  forbidden: 'le compte Google relié n’a pas accès à ce site dans Search Console',
  unauthorized: 'la connexion à Google a expiré, reliez-le de nouveau dans Réglages',
  invalid: 'Search Console refuse ces adresses',
  error: 'Search Console ne répond pas',
}

export function summarizeIndexCheck(report: IndexCheckReport): { text: string; failed: boolean } {
  if (report.status === 'skipped') {
    if (report.skipReason === 'already_running') return { text: 'Une vérification est déjà en cours.', failed: false }
    if (report.skipReason === 'no_property') return { text: 'Le site reste à choisir dans Search Console.', failed: true }
    return { text: 'Google n’est pas relié à ce site.', failed: true }
  }

  if (report.status === 'failed') {
    return { text: report.stoppedBy ? `Vérification impossible : ${STOP_REASONS[report.stoppedBy]}.` : `La vérification n’a pas abouti : ${report.error ?? 'erreur inconnue'}.`, failed: true }
  }

  if (report.inspected === 0 && !report.stoppedBy) {
    return { text: 'Rien à revérifier : chaque page a été vérifiée il y a moins de six heures.', failed: false }
  }

  const checked = `${report.inspected} page${report.inspected > 1 ? 's' : ''} vérifiée${report.inspected > 1 ? 's' : ''}`
  const resent = report.resubmitted > 0 ? `, ${report.resubmitted} renvoyée${report.resubmitted > 1 ? 's' : ''} à Google` : ''
  const stop = report.stoppedBy ? `, puis arrêt : ${STOP_REASONS[report.stoppedBy]}` : ''
  return { text: `${checked}${resent}${stop}.`, failed: report.stoppedBy !== null }
}
