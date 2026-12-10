// ─────────────────────────────────────────────────────────────────────────────
// L12c — la fiche de recherche d'une page, lue par PostgREST, contre le Supabase
// LOCAL (SERP-7)
//
// Les deux projections du lot ne se vérifient qu'ici : `page_payload->…` avec
// alias, dans le flux de la publication (GET /api/generate) et dans la lecture
// d'une fiche (lib/serp/generation-research.ts). Une faute de syntaxe y coûterait
// un 400 de PostgREST, donc un flux VIDE, sans erreur de compilation.
//
// Deux générations écrites sur le site de démonstration Plomberie Martin, l'une
// avec sa fiche et sa couverture, l'autre écrite avant le L12a ; retirées en
// afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createHash, randomUUID } from 'node:crypto'
import type { Client } from 'pg'
import { NextRequest } from 'next/server'
import { connect } from '../scripts/db-connect.mjs'
import { readGenerationResearch } from '@/lib/serp/generation-research'
import type { GenerationFeedResponse } from '@/app/api/generate/feed-types'

// Le flux importe le planificateur pour son POST ; ce test ne lit que le GET.
vi.mock('@/lib/scheduler/cron', () => ({ runCampaignNow: vi.fn() }))
const { GET } = await import('@/app/api/generate/route')

/** md5(seed)::uuid, as db/seed-local.sql derives its ids. */
function seedId(seed: string): string {
  const hex = createHash('md5').update(seed).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

const SITE = seedId('demo-site-martin')
const WITH_RESEARCH = randomUUID()
const WITHOUT_RESEARCH = randomUUID()
const READ_AT = '2026-12-10T08:47:00.000Z'

const PAYLOAD = {
  title: 'Plombier à Troyes',
  htmlContent: '<h1>Plombier à Troyes</h1>',
  searchResearch: {
    query: 'plombier Troyes',
    readAt: READ_AT,
    google: { engine: 'google', fetchedAt: READ_AT, questions: ['Combien coûte un plombier ?'], relatedSearches: [], topResults: [] },
    bing: null,
    competitors: [{ url: 'https://concurrent.test/plombier', position: 1, words: 1200 }],
    medianWordCount: 1200,
    questions: [
      { text: 'Combien coûte un plombier ?', engine: 'google' },
      { text: 'Intervenez-vous le dimanche ?', engine: 'google' },
      { text: 'Faut-il couper l’eau ?', engine: 'google' },
    ],
    relatedSearches: ['plombier pas cher troyes'],
    suggestions: ['plombier troyes urgence'],
    vocabulary: ['dépannage'],
    failures: [{ source: 'bing', cause: 'Quota de recherches épuisé.' }],
  },
  coverageCheck: {
    applies: true,
    mode: 'observe',
    total: 3,
    covered: 2,
    skipped: 0,
    missing: 1,
    meetsThreshold: true,
    questions: [
      { question: 'Combien coûte un plombier ?', engine: 'google', status: 'covered', heading: 'Nos tarifs', declared: true },
      { question: 'Intervenez-vous le dimanche ?', engine: 'google', status: 'covered', heading: 'Le dimanche aussi', declared: true },
      { question: 'Faut-il couper l’eau ?', engine: 'google', status: 'missing', cause: 'not-declared', heading: null },
    ],
  },
}

let db: Client

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  await db.query(
    `insert into public.generations (id, site_id, city, title, status, page_payload, created_at)
     values ($1, $3, 'Troyes', 'Avec fiche', 'generated', $4, now()),
            ($2, $3, 'Troyes', 'Sans fiche', 'generated', '{"title":"Sans fiche"}'::jsonb, now())`,
    [WITH_RESEARCH, WITHOUT_RESEARCH, SITE, JSON.stringify(PAYLOAD)],
  )
})

afterAll(async () => {
  await db?.query('delete from public.generations where id = any($1::uuid[])', [[WITH_RESEARCH, WITHOUT_RESEARCH]])
  await db?.end()
})

describe('la fiche de recherche d’une page (SERP-7)', () => {
  it('le flux porte deux chiffres par ligne, jamais la fiche', async () => {
    const response = await GET(new NextRequest(`http://localhost/api/generate?site_id=${SITE}&limit=200`))
    expect(response.status).toBe(200)

    const feed = (await response.json()) as GenerationFeedResponse
    const withResearch = feed.generations.find((row) => row.id === WITH_RESEARCH)
    const without = feed.generations.find((row) => row.id === WITHOUT_RESEARCH)

    expect(withResearch?.research).toEqual({
      readAt: READ_AT,
      coverage: { total: 3, covered: 2, skipped: 0, applies: true, meetsThreshold: true },
    })
    expect(without?.research).toBeNull()
    // Les alias ne débordent pas du contrat.
    expect(withResearch).not.toHaveProperty('coverage_total')
    expect(withResearch).not.toHaveProperty('research_read_at')
  })

  it('la fiche d’une page se lit en entier, mise en forme', async () => {
    const research = await readGenerationResearch(WITH_RESEARCH)
    expect(research?.sheet?.query).toBe('plombier Troyes')
    expect(research?.sheet?.engines).toEqual([
      { engine: 'google', fetchedAt: READ_AT, cause: null },
      { engine: 'bing', fetchedAt: null, cause: 'Quota de recherches épuisé.' },
    ])
    expect(research?.sheet?.medianWordCount).toBe(1200)
    expect(research?.coverage?.covered).toBe(2)
    expect(research?.coverage?.questions.map((question) => question.status)).toEqual(['covered', 'covered', 'missing'])
  })

  it('une page écrite avant la fiche répond vide, une page inconnue ne répond pas', async () => {
    expect(await readGenerationResearch(WITHOUT_RESEARCH)).toEqual({ sheet: null, coverage: null })
    expect(await readGenerationResearch(randomUUID())).toBeNull()
  })
})
