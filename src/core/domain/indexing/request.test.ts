// ─────────────────────────────────────────────────────────────────────────────
// request — quelle page demander a Google, combien, et ce que veut dire sa reponse
//
// Les cas viennent de l'essai du 05/12 sur cnx-solutions.fr : cinq pages jamais
// explorees, chacune demandee une fois (« Indexing requested »).
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it } from 'vitest'
import {
  FAILED_REQUEST_RETRY_DAYS,
  INDEX_REQUEST_COOLDOWN_DAYS,
  INDEX_REQUESTS_PER_SITE_PER_DAY,
  isPageOutcome,
  isRequestable,
  keepsGoogleOut,
  pageAfterRequest,
  quotaPausedUntil,
  requestsLeftToday,
  stopsAllRequests,
} from './request'

const NOW = new Date('2026-12-05T14:00:00Z') // 15:00 a Paris
const LINK = 'https://search.google.com/search-console/inspect?resource_id=sc-domain:cnx-solutions.fr&id=uWMKEbOv0m9Hq9xsmG6cxg'

const neverCrawled = { state: 'not_discovered', inspection_link: LINK, next_index_request_at: null }

describe('isRequestable', () => {
  it('demande une page jamais exploree, deja inspectee, jamais demandee', () => {
    expect(isRequestable(neverCrawled, NOW)).toBe(true)
  })

  it('ne demande pas une page exploree puis ecartee : Google a juge son contenu', () => {
    expect(isRequestable({ ...neverCrawled, state: 'crawled_not_indexed' }, NOW)).toBe(false)
  })

  it('ne demande ni une page indexee, ni une page a corriger sur le site', () => {
    for (const state of ['indexed', 'blocked', 'fetch_error', 'canonical_elsewhere', 'unchecked']) {
      expect(isRequestable({ ...neverCrawled, state }, NOW)).toBe(false)
    }
  })

  it('attend le lien d inspection de Google : une adresse a sa place donne une 404', () => {
    expect(isRequestable({ ...neverCrawled, inspection_link: null }, NOW)).toBe(false)
  })

  it('respecte le delai avant de redemander', () => {
    expect(isRequestable({ ...neverCrawled, next_index_request_at: '2026-12-05T14:00:01Z' }, NOW)).toBe(false)
    expect(isRequestable({ ...neverCrawled, next_index_request_at: '2026-12-05T14:00:00Z' }, NOW)).toBe(true)
  })
})

describe('keepsGoogleOut', () => {
  it('une page supprimee, ou marquee noindex, ne se demande pas', () => {
    expect(keepsGoogleOut({ status: 404, noindex: false })).toBe(true)
    expect(keepsGoogleOut({ status: 410, noindex: false })).toBe(true)
    expect(keepsGoogleOut({ status: 200, noindex: true })).toBe(true)
  })

  it('une page ouverte se demande', () => {
    expect(keepsGoogleOut({ status: 200, noindex: false })).toBe(false)
  })

  it('un refus ou une panne ne valent peut-etre que pour nous : Google tranche', () => {
    for (const status of [401, 403, 429, 500, 503]) expect(keepsGoogleOut({ status, noindex: true })).toBe(false)
  })
})

describe('requestsLeftToday', () => {
  it('trois par site et par jour', () => {
    expect(INDEX_REQUESTS_PER_SITE_PER_DAY).toBe(3)
    expect(requestsLeftToday([], NOW)).toBe(3)
    expect(requestsLeftToday(['2026-12-05T09:10:00Z', '2026-12-05T13:05:00Z'], NOW)).toBe(1)
    expect(requestsLeftToday(['2026-12-05T08:00:00Z', '2026-12-05T09:00:00Z', '2026-12-05T13:00:00Z', '2026-12-05T13:30:00Z'], NOW)).toBe(0)
  })

  it('compte le jour a Paris, pas en UTC', () => {
    // 23:30 UTC le 04/12 = 00:30 le 05/12 a Paris : c'est aujourd'hui.
    expect(requestsLeftToday(['2026-12-04T23:30:00Z'], NOW)).toBe(2)
    // 22:30 UTC le 04/12 = 23:30 le 04/12 a Paris : c'etait hier.
    expect(requestsLeftToday(['2026-12-04T22:30:00Z'], NOW)).toBe(3)
  })
})

describe('ce qu une reponse veut dire', () => {
  it('session perdue ou verification de securite : tout s arrete', () => {
    expect(stopsAllRequests('login_required')).toBe(true)
    expect(stopsAllRequests('challenge')).toBe(true)
    for (const outcome of ['requested', 'not_offered', 'quota', 'failed'] as const) {
      expect(stopsAllRequests(outcome)).toBe(false)
    }
  })

  it('quota : le site attend 24 heures', () => {
    expect(quotaPausedUntil(NOW).toISOString()).toBe('2026-12-06T14:00:00.000Z')
  })

  it('seules les reponses sur la page s ecrivent sur la page', () => {
    expect(isPageOutcome('requested')).toBe(true)
    expect(isPageOutcome('not_offered')).toBe(true)
    expect(isPageOutcome('failed')).toBe(true)
    expect(isPageOutcome('quota')).toBe(false)
    expect(isPageOutcome('login_required')).toBe(false)
    expect(isPageOutcome('challenge')).toBe(false)
  })
})

describe('pageAfterRequest', () => {
  it('demandee : date de la demande, puis 14 jours de repos', () => {
    expect(pageAfterRequest('requested', NOW)).toEqual({
      index_request_outcome: 'requested',
      index_requested_at: NOW.toISOString(),
      next_index_request_at: new Date(NOW.getTime() + INDEX_REQUEST_COOLDOWN_DAYS * 86_400_000).toISOString(),
    })
  })

  it('un echec technique se retente le lendemain, sans toucher a la derniere demande reussie', () => {
    const update = pageAfterRequest('failed', NOW)
    expect(update).not.toHaveProperty('index_requested_at')
    expect(update.next_index_request_at).toBe(new Date(NOW.getTime() + FAILED_REQUEST_RETRY_DAYS * 86_400_000).toISOString())
  })

  it('pas de bouton « Demander l indexation » : la page attend 14 jours', () => {
    const update = pageAfterRequest('not_offered', NOW)
    expect(update).not.toHaveProperty('index_requested_at')
    expect(update.next_index_request_at).toBe('2026-12-19T14:00:00.000Z')
  })
})
