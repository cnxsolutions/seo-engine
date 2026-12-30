// ─────────────────────────────────────────────────────────────────────────────
// Days and hours, as the screens say them — Pure
// ─────────────────────────────────────────────────────────────────────────────

import { at, parisTime, type ParisTime, type Rhythm, type RunDays } from '@/src/core/domain/schedule/passes'

const DAY_MS = 86_400_000
/** Before it, a pass belongs to the night. */
const NIGHT_ENDS = at(6)

const midnight = (day: string) => new Date(`${day}T00:00:00Z`)
export const daysUntil = (day: string, now: Date) => Math.round((midnight(day).getTime() - midnight(parisTime(now).day).getTime()) / DAY_MS)

/** « vendredi 25 décembre » */
export const longDay = (day: string) => midnight(day).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

/** « aujourd’hui », « demain », « lundi 28 décembre ». */
export function dayLabel(day: string, now: Date): string {
  const days = daysUntil(day, now)
  if (days <= 0) return 'aujourd’hui'
  return days === 1 ? 'demain' : longDay(day)
}

/** « aujourd’hui », « hier », « le 24 décembre ». */
export function pastDayLabel(iso: string, now: Date): string {
  const { day } = parisTime(new Date(iso))
  const days = daysUntil(day, now)
  if (days >= 0) return 'aujourd’hui'
  return days === -1 ? 'hier' : `le ${midnight(day).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' })}`
}

/** « aujourd’hui à 1 h 41 », « hier à 11 h 02 ». */
export const pastMomentLabel = (iso: string, now: Date): string => `${pastDayLabel(iso, now)} à ${clockLabel(parisTime(new Date(iso)).minutes)}`

/** « 9 h », « 21 h 20 ». */
export const clockLabel = (minutes: number): string =>
  `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${String(minutes % 60).padStart(2, '0')}` : ''}`

/** The small hours of tomorrow are « cette nuit » for whoever reads it in the day. */
function nightLabel({ day, minutes }: ParisTime, now: Date): string | null {
  const days = daysUntil(day, now)
  if (minutes >= NIGHT_ENDS || days > 1) return null
  return days === 1 && parisTime(now).minutes < NIGHT_ENDS ? 'la nuit prochaine' : 'cette nuit'
}

/** « aujourd’hui à 13 h 20 », « cette nuit à 1 h 30 », « demain entre 8 h 20 et 8 h 40 ». */
export function passLabel(time: ParisTime, now: Date, lateBy = 0): string {
  const hour = lateBy > 0 ? `entre ${clockLabel(time.minutes)} et ${clockLabel(time.minutes + lateBy)}` : `à ${clockLabel(time.minutes)}`
  return `${nightLabel(time, now) ?? dayLabel(time.day, now)} ${hour}`
}

const DAYS: Readonly<Record<RunDays, string>> = {
  daily: 'chaque jour',
  weekdays: 'du lundi au vendredi',
  working: 'du lundi au vendredi, hors jours fériés,',
  tuesdays: 'chaque mardi',
}

/** « chaque nuit à 1 h 30 », « du lundi au vendredi à 13 h 20 et 18 h 10 ». */
export function rhythmLabel({ passes, days }: Rhythm): string {
  const hours = passes.map(clockLabel)
  const list = hours.length > 1 ? `${hours.slice(0, -1).join(', ')} et ${hours[hours.length - 1]}` : hours[0]
  return `${days === 'daily' && passes.every((pass) => pass < NIGHT_ENDS) ? 'chaque nuit' : DAYS[days]} à ${list}`
}
