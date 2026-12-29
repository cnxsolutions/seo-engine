// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — from the domains read to one prospect per company
// docs/cadrage-leads.md QUAL-1, QUAL-4, R1, R2b, R4, R5, R6 (P3)
// ─────────────────────────────────────────────────────────────────────────────
//
// A company may have several domains read for it: the ones its name suggested
// (P2), and any site that declares its SIREN. One prospect comes out, on the
// domain that is most surely its own:
//   - « siren »: the site declares the company's SIREN — a proof (R5);
//   - « indice »: no SIREN, but the site names the company and shows the address
//     of its head office, or AFNIC listed the domain within a month of the
//     company's creation. An operator confirms it before any e-mail (R5);
//   - the name and the town alone say nothing: a new company often bears the
//     name of an older one, whose site this is;
//   - a site that declares ANOTHER company's SIREN is that company's, never ours.
// A company whose domain is a client's site is a client (R1): no prospect.
//
// The score (QUAL-4) is the need (the class of the site) times the priority of
// the activity (R2b). Freshness is not frozen into it: it changes every day.
// The contact window of R6 is stored instead, and the queue of P5 keeps only
// the prospects inside it, freshest first. A site that a review (QUAL-5) finds
// appeared since the previous look: its window starts at the review.

import { shiftDay } from './collection-days'
import type { DnsResult } from './domains'
import { establishedWindow } from './established'
import { hasSite, type SiteClass } from './site'

export type MatchLevel = 'siren' | 'indice'
export const MATCH_LEVELS: readonly MatchLevel[] = ['siren', 'indice']

/** What was learnt about one domain. */
export interface DomainReading {
  domain: string
  dns: DnsResult
  /** The day AFNIC listed it as registered, when it did. */
  registeredOn: string | null
  readAt: string | null
  /** Null when not read: no address on the web, or robots.txt closed it. */
  siteClass: SiteClass | null
  siteUrl: string | null
  sirensFound: readonly string[]
  email: string | null
  emailPage: string | null
  /** The name and the town of the company it was tried for were on the site. */
  nameSeen: boolean | null
  /** The address of its head office was on the site. */
  addressSeen: boolean | null
}

export interface CompanyToQualify {
  siren: string
  activity: string | null
  createdOn: string
  /** The day of its last review at J+30 or J+60 (QUAL-5), null before any. */
  reviewedOn: string | null
  /** The day it was read, for a firm already in business (P9e); null for a company read as it was being created. */
  establishedOn: string | null
}

export interface Prospect {
  siren: string
  domain: string | null
  match: MatchLevel | null
  /** Null when the site exists but robots.txt closed it to us. */
  siteClass: SiteClass | null
  email: string | null
  emailPage: string | null
  score: number
  contactFrom: string
  contactUntil: string
}

export type Qualification = { status: 'prospect'; prospect: Prospect } | { status: 'client'; domain: string }

/** A domain registered this close to the company's creation is likely its own. */
export const REGISTRATION_NEAR_CREATION_DAYS = 30

/** How surely `reading` is the site of `siren`; null when it is not, or nothing says so. */
export function matchOf(siren: string, createdOn: string, reading: DomainReading): MatchLevel | null {
  if (reading.sirensFound.includes(siren)) return 'siren'
  if (reading.sirensFound.length > 0) return null
  if (reading.nameSeen && reading.addressSeen) return 'indice'
  if (reading.registeredOn && Math.abs(daysBetween(createdOn, reading.registeredOn)) <= REGISTRATION_NEAR_CREATION_DAYS) return 'indice'
  return null
}

/** No web address is no site; a site read has its class; a site closed to robots, unknown. */
export function siteClassOf(reading: DomainReading): SiteClass | null {
  if (reading.dns !== 'web') return 'aucun'
  return reading.siteClass
}

export function qualify(
  company: CompanyToQualify,
  readings: readonly DomainReading[],
  { priorityActivities, clientHosts }: { priorityActivities: readonly string[]; clientHosts: ReadonlySet<string> },
): Qualification {
  const theirs = readings
    .map((reading) => ({ reading, match: matchOf(company.siren, company.createdOn, reading) }))
    .filter((entry): entry is { reading: DomainReading; match: MatchLevel } => entry.match !== null)

  const client = theirs.find((entry) => clientHosts.has(entry.reading.domain))
  if (client) return { status: 'client', domain: client.reading.domain }

  // The proof first, then the domain with an address, then a .fr.
  theirs.sort(
    (a, b) =>
      MATCH_LEVELS.indexOf(a.match) - MATCH_LEVELS.indexOf(b.match) ||
      Number(b.reading.email !== null) - Number(a.reading.email !== null) ||
      Number(b.reading.domain.endsWith('.fr')) - Number(a.reading.domain.endsWith('.fr')),
  )
  const best = theirs[0] ?? null
  const siteClass = best ? siteClassOf(best.reading) : 'aucun'
  // Only companies without a site are reviewed: one they have now opened since.
  const appearedOn = company.reviewedOn && hasSite(siteClass) ? company.reviewedOn : null
  const window = company.establishedOn
    ? establishedWindow(company.establishedOn)
    : contactWindow(company.createdOn, best?.reading.registeredOn ?? null, appearedOn)
  return {
    status: 'prospect',
    prospect: {
      siren: company.siren,
      domain: best?.reading.domain ?? null,
      match: best?.match ?? null,
      siteClass,
      email: best?.reading.email ?? null,
      emailPage: best?.reading.email ? best.reading.emailPage : null,
      score: leadScore(siteClass, isPriorityActivity(company.activity, priorityActivities)),
      contactFrom: window.from,
      contactUntil: window.until,
    },
  }
}

// ─── Score (QUAL-4, R2b) ─────────────────────────────────────────────────────

/** How much a company needs CNX, by the state of its site. */
const NEED: Readonly<Record<SiteClass, number>> = { aucun: 1, parking: 1, construction: 0.9, faible: 0.7, correct: 0.3 }
/** A site we could not read: a real one, most likely, of unknown quality. */
const UNKNOWN_NEED = 0.5
const OTHER_ACTIVITY_WEIGHT = 0.6

/** 0 to 100. */
export function leadScore(siteClass: SiteClass | null, priority: boolean): number {
  return Math.round(100 * (siteClass ? NEED[siteClass] : UNKNOWN_NEED) * (priority ? 1 : OTHER_ACTIVITY_WEIGHT))
}

/** R2b: accountants (CNX, 29/12/2026), building and renovation (NAF division F), architects and landscapers. */
export const DEFAULT_PRIORITY_ACTIVITIES: readonly string[] = ['69.20', '41', '42', '43', '71.11Z', '81.30Z']

/** A division (`43`), a group (`43.2`), a class (`43.22`) or a subclass (`43.22A`). */
const ACTIVITY_PREFIX = /^\d{2}(?:\.\d{1,2}[A-Z]?)?$/

/** The codes typed in the settings, and the ones that are not codes. */
export function parseActivityList(raw: string): { codes: string[]; invalid: string[] } {
  const entries = raw.split(/[\s,;]+/).map((entry) => entry.trim().toUpperCase()).filter(Boolean)
  return {
    codes: [...new Set(entries.filter((entry) => ACTIVITY_PREFIX.test(entry)))],
    invalid: entries.filter((entry) => !ACTIVITY_PREFIX.test(entry)),
  }
}

export function isPriorityActivity(activity: string | null, prefixes: readonly string[]): boolean {
  const code = activity?.toUpperCase() ?? ''
  return code !== '' && prefixes.some((prefix) => code.startsWith(prefix))
}

// ─── Contact window (R6) ─────────────────────────────────────────────────────

export const CONTACT_FROM_DAYS = 3
export const CONTACT_UNTIL_DAYS = 30

/**
 * From J+3 to J+30 after the creation, or after the domain or the site appeared
 * if later: its AFNIC registration, the review that found it.
 */
export function contactWindow(createdOn: string, ...appeared: ReadonlyArray<string | null>): { from: string; until: string } {
  const start = appeared.reduce<string>((latest, day) => (day && day > latest ? day : latest), createdOn)
  return { from: shiftDay(start, CONTACT_FROM_DAYS), until: shiftDay(start, CONTACT_UNTIL_DAYS) }
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}
