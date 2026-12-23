// ─────────────────────────────────────────────────────────────────────────────
// planner-client — l'appel au conteneur `indexer` pour le planificateur Google Ads
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it, vi } from 'vitest'
import { keywordPlannerFromEnv } from './planner-client'

const ENV = { INDEXER_URL: 'http://indexer:8080/', INDEXER_TOKEN: 'jeton-de-test-assez-long' }

const IDEA = {
  keyword: 'couvreur', volumeLow: 10000, volumeHigh: 100000, trend3m: 0, trendYoy: -10,
  competition: 'medium', competitionIndex: 44, bidLow: 2.71, bidHigh: 10.32,
}

function respond(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
}

describe('keywordPlannerFromEnv', () => {
  it('sans adresse ou sans jeton : fonction desactivee', () => {
    expect(keywordPlannerFromEnv({})).toBeNull()
    expect(keywordPlannerFromEnv({ INDEXER_URL: 'http://indexer:8080' })).toBeNull()
  })

  it('envoie les graines avec le jeton, et rend les volumes', async () => {
    const fetchImpl = respond(200, { outcome: 'ok', detail: null, mode: 'ranges', ideas: [IDEA] })

    const answer = await keywordPlannerFromEnv(ENV, fetchImpl)!.findIdeas(['couvreur'])

    expect(answer).toEqual({ outcome: 'ok', detail: null, mode: 'ranges', ideas: [IDEA] })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://indexer:8080/keyword-ideas')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jeton-de-test-assez-long')
    expect(JSON.parse(String(init.body))).toEqual({ seeds: ['couvreur'] })
  })

  it('trop de graines : refuse sans appeler l indexer', async () => {
    const fetchImpl = respond(200, {})
    const answer = await keywordPlannerFromEnv(ENV, fetchImpl)!.findIdeas(Array.from({ length: 11 }, (_, i) => `mot ${i}`))
    expect(answer.outcome).toBe('failed')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('indexer occupe : echec explicite', async () => {
    const answer = await keywordPlannerFromEnv(ENV, respond(409, { error: 'busy' }))!.findIdeas(['couvreur'])
    expect(answer).toMatchObject({ outcome: 'failed', ideas: [] })
    expect(answer.detail).toContain('occupé')
  })

  it('perte de session : rendue telle quelle, pour bloquer la session', async () => {
    const body = { outcome: 'challenge', detail: 'Vérification', mode: null, ideas: [] }
    expect(await keywordPlannerFromEnv(ENV, respond(200, body))!.findIdeas(['couvreur'])).toEqual(body)
  })

  it('reponse inattendue : echec, jamais des volumes supposes', async () => {
    const bad = { outcome: 'ok', detail: null, mode: 'ranges', ideas: [{ ...IDEA, competition: 'énorme' }] }
    expect((await keywordPlannerFromEnv(ENV, respond(200, bad))!.findIdeas(['couvreur'])).outcome).toBe('failed')
    expect((await keywordPlannerFromEnv(ENV, respond(500, {}))!.findIdeas(['couvreur'])).outcome).toBe('failed')
  })

  it('indexer injoignable : echec technique', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('ECONNREFUSED') })
    const answer = await keywordPlannerFromEnv(ENV, fetchImpl)!.findIdeas(['couvreur'])
    expect(answer).toEqual({ outcome: 'failed', detail: 'indexer injoignable : ECONNREFUSED', mode: null, ideas: [] })
  })
})
