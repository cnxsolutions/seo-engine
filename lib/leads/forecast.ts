// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — when a waiting prospect's turn comes — Pure
// docs/cadrage-leads.md § P9g
// ─────────────────────────────────────────────────────────────────────────────
//
// A forecast, from the queue as it stands: an accountant collected tomorrow goes
// ahead of a plumber who waits today.

import { longDay, passLabel, rhythmLabel } from '@/lib/schedule/labels'
import { AGENDA } from '@/src/core/domain/schedule/agenda'
import { nthPass } from '@/src/core/domain/schedule/passes'
import type { SiteClass } from '@/src/core/domain/leads/site'
import { PLACED_PER_PASS } from '@/src/core/domain/leads/standing'
import { SENDING_TEXT, STANDING_TEXT } from './labels'
import type { LeadStanding } from './standing-store'

/**
 * What comes next for a prospect whose place is not known: its site read first,
 * then its search. `queue`: the prospects to look for on Maps, in order, cut at `limit`.
 */
export function standingNote(leadId: string, standing: LeadStanding | null, queue: readonly string[], limit: number, now: Date): string {
  const nextReading = passLabel(nthPass(AGENDA.reading, 1, now), now)
  if (!standing) return STANDING_TEXT.toRead(nextReading)
  if (standing.audience === 'shop') return STANDING_TEXT.shopDue(nextReading)
  const index = queue.indexOf(leadId)
  if (index < 0 && queue.length < limit) return STANDING_TEXT.notDue(rhythmLabel(AGENDA.places))
  const ahead = index < 0 ? queue.length : index
  const when = passLabel(nthPass(AGENDA.places, 1 + Math.floor(ahead / PLACED_PER_PASS), now), now)
  return index < 0 ? STANDING_TEXT.farOff(when) : STANDING_TEXT.due(when, index + 1)
}

/** Why an e-mail whose audit cannot be made again waits, and until when. */
export function blockedNote(siteClass: SiteClass | null, contactUntil: string, now: Date): string {
  const next = nthPass(AGENDA.night, 1, now)
  if (next.day > contactUntil) return SENDING_TEXT.blockedLast
  const why = siteClass === 'construction' ? SENDING_TEXT.blockedWaitingPage : SENDING_TEXT.blockedOther
  return `${why} ${SENDING_TEXT.blockedRetry(passLabel(next, now), longDay(contactUntil))}`
}
