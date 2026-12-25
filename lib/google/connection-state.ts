// ─────────────────────────────────────────────────────────────────────────────
// The Google connection of a site, in words (U6) — Pure
// ─────────────────────────────────────────────────────────────────────────────
//
// Two things come through one account: the figures of the site, and its business
// profile. Each is said in one line — where it stands, what it changes — and
// « nothing was measured » is never told as « nobody comes ».

import type { GscCoverage } from '@/lib/google/performance'
import type { GbpAccessProbe, GoogleSyncState } from '@/lib/google/sync'
import { counted } from '@/lib/home/state'
import { pastDayLabel } from '@/lib/keywords/labels'

export interface ConnectionLine {
  tone: 'good' | 'info' | 'warning' | 'critical' | 'neutral'
  label: string
  text: string
}

/** What the engine did on the profile (sites/[id]/gbp-stats.ts); null when it could not be counted. */
export interface ProfilePosts {
  published: number
  pending: number
  uncertain: number
}

/** A reading marked as running for longer was left behind by a process that died. */
export const READING_LOST_AFTER_MS = 10 * 60 * 1000

/** Google's default on a recent project: not a failure, and nothing the site can settle. */
export const PROFILE_NOT_OPENED = 'Google n’a pas encore ouvert ses fiches à cet outil : c’est une demande à lui faire, pas une panne. Les pages et les chiffres du site n’en dépendent pas.'

/** Google's own page on opening the profiles: it carries the form. */
export const PROFILE_REQUEST = 'https://developers.google.com/my-business/content/limits'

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
  if (gsc.status !== 'success') return { tone: 'warning', label: 'Jamais lus', text: 'Aucune lecture n’a encore eu lieu. Elle part seule chaque nuit, ou tout de suite d’ici.' }
  if (coverage.readable && coverage.rowCount === 0) {
    return { tone: 'warning', label: 'Rien à lire', text: 'Google répond, mais n’a encore montré ce site à personne. C’est normal pour un site récent ; sinon, vérifiez le site choisi.' }
  }
  return { tone: 'good', label: 'À jour', text: `${known ? `${known}, lus` : 'Affichages et clics lus'} ${last ?? 'cette nuit'}. Google les donne avec environ trois jours de retard.` }
}

export function profileLine(state: Pick<GoogleSyncState, 'gbp' | 'gbpLocationId' | 'scopes'>, probe: GbpAccessProbe | null, posts: ProfilePosts | null, now: Date): ConnectionLine {
  const left = posts ? posts.pending + posts.uncertain : 0
  const waiting = left === 0 ? '' : left === 1 ? ' Un post attend.' : ` ${left} posts attendent.`
  if (state.gbp.status === 'quota_exhausted' || probe?.status === 'quota_exhausted') return { tone: 'warning', label: 'Pas encore ouverte', text: `${PROFILE_NOT_OPENED}${waiting}` }
  if (probe && !probe.available) return { tone: 'warning', label: 'Injoignable', text: probe.message }
  if (!state.gbpLocationId) return { tone: 'neutral', label: 'Aucune fiche', text: 'Les pages se publient normalement sans elle, mais aucun post ne peut paraître sur Google.' }
  if (!canWriteProfile(state.scopes)) return { tone: 'critical', label: 'Autorisation manquante', text: `Le compte relié ne laisse pas l’outil écrire sur la fiche : aucun post ne peut partir. Reconnectez Google pour l’accorder.${waiting}` }
  if (state.gbp.status === 'failed') return { tone: 'critical', label: 'En échec', text: `La dernière lecture de la fiche a échoué.${state.gbp.error ? ` Google a répondu : « ${state.gbp.error} ».` : ''}` }

  const read = state.gbp.lastSyncAt ? `Avis, horaires et photos lus ${pastDayLabel(state.gbp.lastSyncAt, now)}.` : 'Avis, horaires et photos pas encore lus.'
  return { tone: 'good', label: 'Reliée', text: `${read} ${postsSentence(posts)}` }
}

export const canWriteProfile = (scopes: readonly string[]) => scopes.some((scope) => scope.includes('business.manage'))

function postsSentence(posts: ProfilePosts | null): string {
  if (!posts) return 'Ses posts n’ont pas pu être comptés.'
  if (posts.published + posts.pending + posts.uncertain === 0) return 'Aucun post écrit par l’outil.'
  const parts = [counted(posts.published, 'post') + ' en ligne']
  if (posts.pending > 0) parts.push(`${counted(posts.pending, 'post')} en préparation`)
  // The write was sent and the answer lost: the next attempt reads the profile first.
  if (posts.uncertain > 0) parts.push(`${counted(posts.uncertain, 'post')} à vérifier`)
  return `${parts.join(', ')}.`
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
  switch (read('gbp')) {
    case 'success':
      return { tone: 'good', title: 'Fiche à jour', body: 'Avis, horaires et photos viennent d’être lus.' }
    case 'quota_exhausted':
      return { tone: 'warning', title: 'Fiche pas encore ouverte', body: PROFILE_NOT_OPENED }
    case 'failed':
      return { tone: 'critical', title: 'Fiche non lue', body: error ?? 'Google n’a pas répondu.' }
    case 'skipped':
      return { tone: 'warning', title: 'Aucune fiche choisie', body: 'Choisissez d’abord la fiche de cet établissement.' }
  }
  if (error) return { tone: 'critical', title: 'Google n’est pas relié', body: error }
  if (read('selected')) return { tone: 'info', title: 'Choix enregistré', body: 'L’outil lit les chiffres de Google. Rechargez la page dans une minute.' }
  return null
}
