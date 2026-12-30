// ─────────────────────────────────────────────────────────────────────────────
// The Google connection of a site, in words (U6) — Pure
// ─────────────────────────────────────────────────────────────────────────────
//
// One line: where the figures stand, what it changes. « Nothing was measured » is
// never told as « nobody comes ». The business profile says its own: lib/gbp/state.ts.

import type { GscCoverage } from '@/lib/google/performance'
import type { GoogleSyncState } from '@/lib/google/sync'
import { pastDayLabel, rhythmLabel } from '@/lib/schedule/labels'
import { AGENDA } from '@/src/core/domain/schedule/agenda'

export interface ConnectionLine {
  tone: 'good' | 'info' | 'warning' | 'critical' | 'neutral'
  label: string
  text: string
}

/** A reading marked as running for longer was left behind by a process that died. */
export const READING_LOST_AFTER_MS = 10 * 60 * 1000

const dayMonth = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' })

export function figuresLine({ gscProperty, gsc }: Pick<GoogleSyncState, 'gscProperty' | 'gsc'>, coverage: GscCoverage, now: Date): ConnectionLine {
  if (!gscProperty) return { tone: 'warning', label: 'À choisir', text: 'Le compte est relié, mais aucun site n’y est choisi : aucun chiffre n’arrive.' }

  const last = gsc.lastSyncAt ? pastDayLabel(gsc.lastSyncAt, now) : null
  const known = coverage.lastDate ? `Affichages et clics connus jusqu’au ${dayMonth(coverage.lastDate)}` : null
  if (gsc.status === 'running') {
    const lost = gsc.lastSyncAt !== null && now.getTime() - Date.parse(gsc.lastSyncAt) > READING_LOST_AFTER_MS
    return lost
      ? { tone: 'critical', label: 'Interrompue', text: 'La dernière lecture s’est arrêtée en route. Relancez-la.' }
      : { tone: 'info', label: 'En cours', text: 'L’outil lit les chiffres de Google. Rechargez la page dans une minute.' }
  }
  if (gsc.status === 'failed') {
    const why = gsc.error ? ` Google a répondu : « ${gsc.error} ».` : ''
    return { tone: 'critical', label: 'En échec', text: `La dernière lecture${last ? `, ${last},` : ''} a échoué.${why}${known ? ` ${known}.` : ''}` }
  }
  if (gsc.status !== 'success') return { tone: 'warning', label: 'Jamais lus', text: `Aucune lecture n’a encore eu lieu. Elle part seule ${rhythmLabel(AGENDA.searchConsole)}, ou tout de suite d’ici.` }
  if (coverage.readable && coverage.rowCount === 0) {
    return { tone: 'warning', label: 'Rien à lire', text: 'Google répond, mais n’a encore montré ce site à personne. C’est normal pour un site récent ; sinon, vérifiez le site choisi.' }
  }
  return { tone: 'good', label: 'À jour', text: `${known ? `${known}, lus` : 'Affichages et clics lus'} ${last ?? 'cette nuit'}. Google les donne avec environ trois jours de retard.` }
}

/** What the gesture just made gave: the routes come back to the settings with it in the address. */
export function gestureNotice(query: Record<string, string | string[] | undefined>): { tone: 'good' | 'info' | 'warning' | 'critical'; title: string; body: string } | null {
  const read = (key: string) => [query[key]].flat()[0] ?? null
  const error = read('error')

  switch (read('gsc')) {
    case 'success':
      return Number(read('rows') ?? 0) > 0
        ? { tone: 'good', title: 'Chiffres à jour', body: 'Affichages et clics viennent d’être lus.' }
        : { tone: 'warning', title: 'Google n’a rien à montrer', body: 'Il répond sans erreur, mais n’a encore montré ce site à personne sur la période.' }
    case 'failed':
      return { tone: 'critical', title: 'Chiffres non lus', body: error ?? 'Google n’a pas répondu.' }
    case 'skipped':
      return { tone: 'warning', title: 'Aucun site choisi', body: 'Choisissez d’abord le site à suivre dans ce compte Google.' }
  }
  if (error) return { tone: 'critical', title: 'Google n’est pas relié', body: error }
  if (read('selected')) return { tone: 'info', title: 'Choix enregistré', body: 'L’outil lit les chiffres de Google. Rechargez la page dans une minute.' }
  return null
}
