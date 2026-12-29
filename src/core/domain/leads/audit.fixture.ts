// Read by the tests of the e-mail and of the queue: a prospect nobody finds on
// Google Maps, beside a first one with more reviews and more pages.

import type { AuditFindings, ReadPlace } from './audit'

const ALPHA = { rank: 1, name: 'Alpha', website: 'https://alpha.example/', rating: 4.9, reviews: 130 }

export const ABSENT_PLACE: ReadPlace = {
  query: 'plombier Troyes', outcome: 'absent', rank: null, resultsRead: 57, readOn: '2026-12-19', own: null, leaders: [ALPHA], competitor: ALPHA,
}

const test = (mainContentMs: number) => ({ speed: 70, accessibility: 90, quality: 90, seo: 90, mainContentMs })

export const BEHIND: AuditFindings = { place: ABSENT_PLACE, demand: { low: 100, high: 1_000, readOn: '2026-12-19' }, rivalPages: 55, rivalTest: test(7_700), test: test(2_400) }
