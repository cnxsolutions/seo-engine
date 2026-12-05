// ─────────────────────────────────────────────────────────────────────────────
// requester — l'appel au conteneur `indexer`, et tout ce qui peut y mal tourner
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it, vi } from 'vitest'
import { indexerFromEnv } from './requester'

const LINK = 'https://search.google.com/search-console/inspect?resource_id=sc-domain:cnx-solutions.fr&id=uWMKEbOv0m9Hq9xsmG6cxg'
const ENV = { INDEXER_URL: 'http://indexer:8080/', INDEXER_TOKEN: 'jeton-de-test-assez-long' }

function respond(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
}

describe('indexerFromEnv', () => {
  it('sans adresse ou sans jeton : fonction desactivee', () => {
    expect(indexerFromEnv({})).toBeNull()
    expect(indexerFromEnv({ INDEXER_URL: 'http://indexer:8080' })).toBeNull()
    expect(indexerFromEnv({ INDEXER_TOKEN: 'x' })).toBeNull()
  })

  it('envoie le lien avec le jeton, et rend la reponse de Google', async () => {
    const fetchImpl = respond(200, { outcome: 'requested', detail: 'Indexing requested' })

    const answer = await indexerFromEnv(ENV, fetchImpl)!.request(LINK)

    expect(answer).toEqual({ outcome: 'requested', detail: 'Indexing requested' })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://indexer:8080/request-indexing')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jeton-de-test-assez-long')
    expect(JSON.parse(String(init.body))).toEqual({ link: LINK })
  })

  it('n ouvre jamais autre chose que la page d inspection de Search Console', async () => {
    const fetchImpl = respond(200, { outcome: 'requested', detail: null })

    const answer = await indexerFromEnv(ENV, fetchImpl)!.request('https://exemple.fr/page/')

    expect(answer.outcome).toBe('not_offered')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('indexer en erreur : echec technique, la page sera retentee', async () => {
    expect((await indexerFromEnv(ENV, respond(500, {}))!.request(LINK)).outcome).toBe('failed')
  })

  it('reponse inattendue : echec, jamais une demande supposee faite', async () => {
    expect((await indexerFromEnv(ENV, respond(200, { outcome: 'ok' }))!.request(LINK)).outcome).toBe('failed')
  })

  it('indexer injoignable : echec technique', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('ECONNREFUSED') })

    const answer = await indexerFromEnv(ENV, fetchImpl)!.request(LINK)

    expect(answer).toEqual({ outcome: 'failed', detail: 'indexer injoignable : ECONNREFUSED' })
  })
})
