// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — how much leaves, when, and when it stops
// docs/cadrage-leads.md MAIL-5, MAIL-6, R10 (P5)
// ─────────────────────────────────────────────────────────────────────────────
//
// R10 protects the Brevo account, and with it every e-mail contact@ sends:
// 20 a day the first week, then a step a week up to 50; spread over working
// hours rather than at 9:00 sharp; a pause as soon as the bounces pass 3 % or
// the complaints 0.1 % of the last thirty days' sends. With a few dozen sends
// a month, 0.1 % means the first complaint stops everything: on purpose.
//
// Pure: dates are `YYYY-MM-DD` strings; « now » is read in Paris time.

import { shiftDay } from './collection-days'
import { isFrenchPublicHoliday } from './holidays'

/** The daily cap from the first send: day 0 to 6, 20; then a step a week. */
export const DAILY_CAP_STEPS: readonly { fromDay: number; cap: number }[] = [
  { fromDay: 0, cap: 20 },
  { fromDay: 7, cap: 30 },
  { fromDay: 14, cap: 40 },
  { fromDay: 21, cap: 50 },
]

/** Sends leave on working days (weekdays, public holidays apart), from 9:00 to 18:00 Paris time, one pass every ten minutes. */
export const SENDING_HOURS = { start: 9, end: 18 } as const
export const SENDING_PASS_MINUTES = 10

/** R10: the rates are read over the sends of the last thirty days. */
export const RATE_WINDOW_DAYS = 30
export const BOUNCE_RATE_LIMIT = 0.03
export const COMPLAINT_RATE_LIMIT = 0.001

/** The longest corrections of the operator (MAIL-4): migration 038 checks them too. */
export const CORRECTION_CHARS = { company: 120, subject: 160 } as const

/** R7: the reminder, six days after the first e-mail (decision 9). */
export const REMINDER_AFTER_DAYS = 6

/**
 * The cap of `today`. `firstSendDay` is the day of the very first send, null
 * before it: the first day of sending is a day 0 too.
 */
export function dailyCap(firstSendDay: string | null, today: string): number {
  const days = firstSendDay ? daysBetween(firstSendDay, today) : 0
  let cap = DAILY_CAP_STEPS[0].cap
  for (const step of DAILY_CAP_STEPS) if (days >= step.fromDay) cap = step.cap
  return cap
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

const PARIS_CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  weekday: 'short',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

interface ParisClock {
  weekday: string
  /** The day in Paris, `YYYY-MM-DD`. */
  day: string
  minutes: number
}

function parisClock(now: Date): ParisClock {
  const parts = Object.fromEntries(PARIS_CLOCK.formatToParts(now).map((part) => [part.type, part.value]))
  return {
    weekday: parts.weekday,
    day: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  }
}

/** Whether `now` is a sending hour: a working day between 9:00 and 18:00 in Paris. */
export function isSendingTime(now: Date): boolean {
  const { weekday, day, minutes } = parisClock(now)
  if (weekday === 'Sat' || weekday === 'Sun' || isFrenchPublicHoliday(day)) return false
  return minutes >= SENDING_HOURS.start * 60 && minutes < SENDING_HOURS.end * 60
}

/**
 * How many e-mails this pass may send: what is left of the day's cap, shared
 * over the passes left until 18:00 — a few at a time all day long, never the
 * whole cap in one burst.
 */
export function passAllowance(cap: number, sentToday: number, now: Date): number {
  if (!isSendingTime(now)) return 0
  const left = Math.max(cap - sentToday, 0)
  if (left === 0) return 0
  const minutesLeft = SENDING_HOURS.end * 60 - parisClock(now).minutes
  const passesLeft = Math.max(Math.ceil(minutesLeft / SENDING_PASS_MINUTES), 1)
  return Math.ceil(left / passesLeft)
}

const PARIS_OFFSET = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', timeZoneName: 'longOffset' })

/**
 * The instant `day` starts in Paris, as an ISO timestamp with its offset: the
 * day's count of sends starts there. Read at 00:00 UTC, which is still before
 * the 2 a.m. or 3 a.m. change of time: the offset of the night is the right one.
 */
export function parisMidnight(day: string): string {
  const name = PARIS_OFFSET.formatToParts(new Date(`${day}T00:00:00Z`)).find((part) => part.type === 'timeZoneName')?.value
  const offset = !name || name === 'GMT' ? '+00:00' : name.slice(3)
  return `${day}T00:00:00${offset}`
}

/** An address quoted by a server's refusal, masked before it reaches a log (R14). */
export function withoutAddresses(text: string): string {
  return text.replace(/[^\s<>"'(),;:]+@[^\s<>"'(),;:]+/g, '<adresse>')
}

export interface SendingFigures {
  sent: number
  bounced: number
  complained: number
}

export type PauseReason = 'manual' | 'bounces' | 'complaints'

/** Why sending must stop on these figures, or null. A complaint weighs more than a bounce. */
export function automaticPause(figures: SendingFigures): Exclude<PauseReason, 'manual'> | null {
  if (figures.sent <= 0) return null
  if (figures.complained / figures.sent > COMPLAINT_RATE_LIMIT) return 'complaints'
  if (figures.bounced / figures.sent > BOUNCE_RATE_LIMIT) return 'bounces'
  return null
}

/** The first instant the rates count from: thirty days before `today`, at midnight UTC. */
export function rateWindowStart(today: string): string {
  return `${shiftDay(today, -RATE_WINDOW_DAYS)}T00:00:00Z`
}

// ─── What Brevo says about a message ─────────────────────────────────────────

export type DeliveryOutcome = 'bounced' | 'complained' | 'opposed'

/**
 * The events of Brevo's transactional webhook that matter here. A hard bounce,
 * an address Brevo calls invalid or refuses to send to (its blocklist) did not
 * reach anybody: a bounce. A spam report is a complaint, and an opposition. A
 * soft bounce is retried by Brevo; deliveries, opens and clicks are not read.
 */
export function brevoOutcome(event: string): DeliveryOutcome | null {
  switch (event) {
    case 'hard_bounce':
    case 'invalid_email':
    case 'blocked':
      return 'bounced'
    case 'spam':
      return 'complained'
    case 'unsubscribed':
      return 'opposed'
    default:
      return null
  }
}
