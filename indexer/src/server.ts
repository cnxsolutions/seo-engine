// ─────────────────────────────────────────────────────────────────────────────
// The indexer's HTTP face — nine actions, on the Docker network only
// SEO Engine indexer
//   POST /request-indexing { link }    → { outcome, detail }              (L10)
//   POST /keyword-ideas    { seeds }   → { outcome, detail, mode, ideas } (M3)
//   POST /profiles         {}          → { outcome, detail, profiles }    (F1)
//   POST /profile-reading  { listing } → { outcome, detail, reading }     (F1)
//   POST /map-point        { place }   → { outcome, detail, point }       (F2)
//   POST /map-positions    { keywords, point, feature } → { outcome, detail, positions } (F2)
//   POST /map-search       { query }   → { outcome, detail, places }      (P9a)
//   POST /posts            { listing } → { outcome, detail, posts }       (F3)
//   POST /post-publish     { listing, text, link } → { outcome, detail, clicked, posts } (F3)
// ─────────────────────────────────────────────────────────────────────────────
//
// The engine (lib/indexing/requester.ts, lib/keywords/planner-client.ts,
// lib/gbp/browser.ts) is the only caller. No port is published
// (docker-compose.prod.yml): only containers of the same compose project reach
// it. Chrome's remote control is NEVER exposed — a leaked token lets someone run
// one of these actions, not drive a browser signed in to the owner's Google account.
//
// One action at a time, whichever it is: the Chrome profile cannot be opened twice.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { bearerMatches, isUsableToken } from './auth.ts'
import { listPosts, publishPost } from './business-posts.ts'
import { listProfiles, readProfile } from './business-profile.ts'
import { findKeywordIdeas } from './keyword-planner.ts'
import { findPoint, readPositions, searchPlaces } from './maps.ts'
import { isKeywordList, isPlace, isPoint, isQuery } from './maps-screen.ts'
import { isSeedList } from './planner-screen.ts'
import { isPostDraft } from './post-screen.ts'
import { isListing } from './profile-screen.ts'
import { isInspectionLink } from './screen.ts'
import { requestIndexing } from './search-console.ts'

const PORT = 8080
/** A post of 1 500 characters, emojis and accents included. */
const MAX_BODY_BYTES = 16_384
const PATIENCE_MS = 60_000
const TOKEN = (process.env.INDEXER_TOKEN ?? '').trim()
const DRIVER = { profileDir: '/profile', screensDir: '/screens' }

let busy = false

if (!isUsableToken(TOKEN)) {
  // Fail closed but stay up: the healthcheck says it, every request gets 503.
  console.error('[indexer] INDEXER_TOKEN absent ou trop court (32 caractères au moins) : toute demande sera refusée')
}

const server = createServer((req, res) => {
  handle(req, res).catch((error: unknown) => {
    console.error('[indexer] erreur', error instanceof Error ? error.message : error)
    if (!res.headersSent) send(res, 500, { error: 'erreur interne' })
  })
})

const ACTIONS = new Set(['/request-indexing', '/keyword-ideas', '/profiles', '/profile-reading', '/map-point', '/map-positions', '/map-search', '/posts', '/post-publish'])

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true, configured: isUsableToken(TOKEN), busy })
  if (req.method !== 'POST' || !ACTIONS.has(req.url ?? '')) return send(res, 404, { error: 'introuvable' })
  if (!isUsableToken(TOKEN)) return send(res, 503, { error: 'INDEXER_TOKEN absent' })
  if (!bearerMatches(req.headers.authorization, TOKEN)) return send(res, 401, { error: 'jeton refusé' })

  const body = await readJson(req)
  if (req.url === '/request-indexing') {
    const link = body?.link
    if (!isInspectionLink(link)) return send(res, 400, { error: 'lien d’inspection Search Console attendu' })
    return exclusive(res, 'indexation', () => requestIndexing(link, DRIVER))
  }

  if (req.url === '/profiles') return exclusive(res, 'fiches', () => listProfiles(DRIVER))
  if (req.url === '/profile-reading') {
    const listing = body?.listing
    if (!isListing(listing)) return send(res, 400, { error: 'numéro de fiche attendu' })
    return exclusive(res, 'lecture de fiche', () => readProfile(listing, DRIVER))
  }

  if (req.url === '/posts') {
    const listing = body?.listing
    if (!isListing(listing)) return send(res, 400, { error: 'numéro de fiche attendu' })
    return exclusive(res, 'posts', () => listPosts(listing, DRIVER))
  }
  if (req.url === '/post-publish') {
    const { listing, text, link } = body ?? {}
    const draft = { text, link }
    if (!isListing(listing) || !isPostDraft(draft)) return send(res, 400, { error: 'numéro de fiche, texte et lien attendus' })
    return exclusive(res, 'envoi d’un post', () => publishPost(listing, draft, DRIVER))
  }

  if (req.url === '/map-point') {
    const place = body?.place
    if (!isPlace(place)) return send(res, 400, { error: 'ville attendue' })
    return exclusive(res, 'ville', () => findPoint(place, DRIVER))
  }
  if (req.url === '/map-positions') {
    const { keywords, point, feature } = body ?? {}
    if (!isKeywordList(keywords) || !isPoint(point) || !isListing(feature)) return send(res, 400, { error: 'mots-clés, point et numéro de fiche attendus' })
    return exclusive(res, 'place sur Maps', () => readPositions(keywords, point, feature, DRIVER))
  }

  if (req.url === '/map-search') {
    const query = body?.query
    if (!isQuery(query)) return send(res, 400, { error: 'recherche attendue' })
    return exclusive(res, 'recherche sur Maps', () => searchPlaces(query, DRIVER))
  }

  const seeds = body?.seeds
  if (!isSeedList(seeds)) return send(res, 400, { error: '1 à 10 mots-clés attendus' })
  return exclusive(res, 'mots-clés', () => findKeywordIdeas(seeds, DRIVER))
}

/**
 * One Chrome at a time. A second action waits a minute for the first: since F1 an
 * operator's click opens Chrome too, and a pass that met it lost its turn. Still
 * taken after that, it is refused; nothing is queued here.
 */
async function exclusive(res: ServerResponse, label: string, run: () => Promise<{ outcome: string }>): Promise<void> {
  const patience = Date.now() + PATIENCE_MS
  while (busy) {
    if (Date.now() > patience) return send(res, 409, { error: 'une demande est déjà en cours' })
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
  busy = true
  try {
    const started = Date.now()
    const answer = await run()
    console.log(`[indexer] ${label} : ${answer.outcome} en ${Math.round((Date.now() - started) / 1000)} s`)
    return send(res, 200, answer)
  } finally {
    busy = false
  }
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY_BYTES) return null
    chunks.push(chunk as Buffer)
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

server.listen(PORT, () => console.log(`[indexer] prêt sur le port ${PORT}`))

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => server.close(() => process.exit(0)))
}
