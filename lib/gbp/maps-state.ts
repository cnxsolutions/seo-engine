// ─────────────────────────────────────────────────────────────────────────────
// What the screens say of a place on Google Maps (F2) — Pure
// ─────────────────────────────────────────────────────────────────────────────
//
// « Not among the results » is not « could not be read », and neither is « not
// measured yet » (R6). A week does not make a trend: the difference is told, not
// commented (R7).

import { ordinal } from '@/lib/google/rank'
import type { TrackingTone } from '@/lib/google/tracking'
import { counted } from '@/lib/home/state'
import { pastDayLabel } from '@/lib/keywords/labels'
import { isMeasuring, MAX_TRACKED_KEYWORDS, townName, townOf, trackOf, type Measured, type Movement, type Track } from '@/src/core/domain/gbp/ranking'
import type { LocalKeyword, MapsProfile } from './maps-store'

const TOP = 3
const FIRST_SCREEN = 10

export interface FollowedKeyword extends Pick<LocalKeyword, 'id' | 'keyword' | 'service'> {
  track: Track
  /** Newest first. */
  history: Measured[]
}

/** The followed keywords with where they stand, the best places first; what was never read comes last. */
export function followedKeywords(keywords: readonly LocalKeyword[], measures: ReadonlyMap<string, readonly Measured[]>): FollowedKeyword[] {
  const order = ({ track: { latest } }: FollowedKeyword) => (!latest ? 1e6 : latest.rank ?? 1e5)
  return keywords
    .filter(({ tracked }) => tracked)
    .map(({ id, keyword, service }) => {
      const history = [...(measures.get(id) ?? [])].sort((a, b) => b.measured_on.localeCompare(a.measured_on))
      return { id, keyword, service, history, track: trackOf(history) }
    })
    .sort((a, b) => order(a) - order(b) || a.keyword.localeCompare(b.keyword, 'fr'))
}

export function placeBadge({ latest }: Track): { label: string; tone: TrackingTone } {
  if (!latest) return { label: 'Pas encore lue', tone: 'muted' }
  if (latest.rank === null) return { label: 'Absente', tone: 'warning' }
  return { label: ordinal(latest.rank), tone: latest.rank <= TOP ? 'good' : latest.rank <= FIRST_SCREEN ? 'info' : 'muted' }
}

const places = (count: number) => counted(count, 'place')

export function movementLabel(movement: Movement | null): string {
  switch (movement?.kind) {
    case 'up': return `${places(movement.places)} gagnée${movement.places > 1 ? 's' : ''}`
    case 'down': return `${places(movement.places)} perdue${movement.places > 1 ? 's' : ''}`
    case 'same': return 'Même place'
    case 'entered': return 'Entrée dans la liste'
    case 'left': return `Sortie de la liste, ${ordinal(movement.from)} avant`
    case 'still-absent': return 'Toujours absente'
    case 'first': return 'Première mesure'
    default: return ''
  }
}

export const movementTone = (movement: Movement | null): 'good' | 'bad' | null =>
  movement?.kind === 'up' || movement?.kind === 'entered' ? 'good' : movement?.kind === 'down' || movement?.kind === 'left' ? 'bad' : null

/** Who is ahead, or what was looked at when it is nowhere. */
export function aroundLabel({ latest, stale }: Track, now: Date): string {
  if (!latest) return stale ? 'Google Maps n’a pas pu être lu : l’outil réessaie à la prochaine mesure.' : 'Sa place arrive avec la prochaine mesure.'
  const when = stale ? ` Lue ${pastDayLabel(`${latest.measured_on}T12:00:00Z`, now)} : la dernière tentative n’a rien donné.` : ''
  if (latest.rank === null) {
    return `${latest.results_read === 0 ? 'Google Maps ne montre personne pour cette recherche.' : `Pas parmi les ${latest.results_read} établissements montrés. En tête : ${latest.leaders.join(', ')}.`}${when}`
  }
  if (latest.rank === 1) return `Devant ${counted(latest.results_read - 1, 'autre')}.${when}`
  const ahead = latest.leaders.slice(0, latest.rank - 1)
  return `${latest.rank - 1 > ahead.length ? 'En tête' : 'Devant elle'} : ${ahead.join(', ')}.${when}`
}

const NUMBERS = ['Aucun', 'Un', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept', 'Huit', 'Neuf', 'Dix']

/** « Trois mots-clés sur huit dans les trois premiers ». */
export function mapsTitle(followed: readonly FollowedKeyword[]): string {
  const read = followed.filter(({ track }) => track.latest)
  if (read.length === 0) return 'Sa place n’a pas encore été mesurée'
  const top = read.filter(({ track }) => (track.latest?.rank ?? Infinity) <= TOP).length
  const among = NUMBERS[read.length]?.toLowerCase() ?? String(read.length)
  if (read.length === 1) return top === 1 ? 'Dans les trois premiers pour son mot-clé' : 'Pas dans les trois premiers pour son mot-clé'
  if (top === read.length) return `Dans les trois premiers pour ses ${among} mots-clés`
  return top === 0 ? `Pas encore dans les trois premiers, sur ${among} mots-clés` : `${NUMBERS[top] ?? top} mot${top > 1 ? 's' : ''}-clé${top > 1 ? 's' : ''} sur ${among} dans les trois premiers`
}

/** The line of the card: places, and what the week changed. */
export function mapsSentence(followed: readonly FollowedKeyword[]): string {
  const count = (kinds: ReadonlyArray<Movement['kind']>) => followed.filter(({ track: { movement } }) => movement && kinds.includes(movement.kind)).length
  const [up, down] = [count(['up', 'entered']), count(['down', 'left'])]
  const moves = [up > 0 && `${up} ${up > 1 ? 'montent' : 'monte'}`, down > 0 && `${down} ${down > 1 ? 'descendent' : 'descend'}`].filter(Boolean)
  return `Sur Google Maps : ${lowerFirst(mapsTitle(followed))}${moves.length > 0 ? `, ${moves.join(', ')}` : ''}.`
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

export const areaOf = ({ search_area: area, address_line: address }: Pick<MapsProfile, 'search_area' | 'address_line'>): string | null => area ?? townOf(address)

export type MeasureState = { kind: 'running' } | { kind: 'idle'; problem: string | null }

const MEASURE_PROBLEMS: Readonly<Record<string, string>> = {
  challenge: 'Google a demandé de prouver que ce n’est pas un robot : l’outil n’insiste pas, il réessaiera mardi.',
  failed: 'La dernière mesure n’a pas abouti : l’outil réessaie demain à 16 h.',
  busy: 'La dernière mesure s’est arrêtée en route, le navigateur du serveur était pris : l’outil réessaie demain à 16 h.',
  no_town: 'L’outil ne sait pas d’où regarder : cette fiche ne montre pas son adresse. Indiquez sa ville plus bas.',
  running: 'La dernière mesure s’est arrêtée en route : l’outil réessaie demain à 16 h.',
}

export function measureState(profile: MapsProfile, now: Date): MeasureState {
  if (isMeasuring(profile, now)) return { kind: 'running' }
  return { kind: 'idle', problem: MEASURE_PROBLEMS[profile.ranked_outcome ?? ''] ?? null }
}

/** What the measure is, said once under the title. */
export function measureNote(profile: Pick<MapsProfile, 'search_area' | 'address_line'>, followed: readonly FollowedKeyword[], now: Date): string {
  const area = areaOf(profile)
  const last = followed.flatMap(({ track }) => track.latest?.measured_on ?? []).sort().at(-1)
  return [
    `Ce que voit un client qui cherche${area ? ` depuis ${townName(area)}` : ' dans sa ville'}, sans compte Google. Les publicités ne comptent pas.`,
    last ? `Mesurée ${pastDayLabel(`${last}T12:00:00Z`, now)}, puis chaque mardi.` : 'Mesurée chaque mardi.',
  ].join(' ')
}

export const MEASURE_REFUSALS = {
  off: 'Le navigateur du serveur n’est pas installé ici : cette mesure n’existe qu’en production.',
  stopped: 'Google demande de se reconnecter : plus rien ne se lit avant. L’accueil dit comment faire.',
  running: 'Une mesure est déjà en cours.',
} as const

// ─── Choosing the keywords ───────────────────────────────────────────────────

export interface KeywordChoice {
  id: string
  keyword: string
  ticked: boolean
}

/** By service. Nothing followed yet: the shortest search of each service is ticked, the most general one, so that every service is covered. */
export function keywordChoices(keywords: readonly LocalKeyword[]): Array<{ service: string; choices: KeywordChoice[] }> {
  const chosen = keywords.some(({ tracked }) => tracked)
  const groups = new Map<string, LocalKeyword[]>()
  for (const keyword of keywords) {
    const service = keyword.service ?? 'Ajoutés par vous'
    groups.set(service, [...(groups.get(service) ?? []), keyword])
  }
  let left = MAX_TRACKED_KEYWORDS
  return [...groups].map(([service, members]) => {
    const general = [...members].sort((a, b) => a.keyword.length - b.keyword.length)[0]
    const suggested = !chosen && left > 0 ? general.id : null
    if (suggested) left--
    return { service, choices: members.map(({ id, keyword, tracked }) => ({ id, keyword, ticked: chosen ? tracked : id === suggested })) }
  })
}
