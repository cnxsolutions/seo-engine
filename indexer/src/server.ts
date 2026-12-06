// ─────────────────────────────────────────────────────────────────────────────
// The indexer's HTTP face — ONE action, on the Docker network only
// SEO Engine indexer - POST /request-indexing { link } → { outcome, detail }
// ─────────────────────────────────────────────────────────────────────────────
//
// The engine (lib/indexing/requester.ts) is the only caller. No port is
// published (docker-compose.prod.yml): only containers of the same compose
// project reach it. Chrome's remote control is NEVER exposed — a leaked token
// lets someone request indexing, not drive a browser signed in to the owner's
// Google account.
//
// One request at a time: the Chrome profile cannot be opened twice.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { bearerMatches, isUsableToken } from './auth.ts'
import { isInspectionLink } from './screen.ts'
import { requestIndexing } from './search-console.ts'

const PORT = 8080
const MAX_BODY_BYTES = 4_096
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

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true, configured: isUsableToken(TOKEN), busy })
  if (req.method !== 'POST' || req.url !== '/request-indexing') return send(res, 404, { error: 'introuvable' })
  if (!isUsableToken(TOKEN)) return send(res, 503, { error: 'INDEXER_TOKEN absent' })
  if (!bearerMatches(req.headers.authorization, TOKEN)) return send(res, 401, { error: 'jeton refusé' })

  const link = (await readJson(req))?.link
  if (!isInspectionLink(link)) return send(res, 400, { error: 'lien d’inspection Search Console attendu' })
  if (busy) return send(res, 409, { error: 'une demande est déjà en cours' })

  busy = true
  try {
    const started = Date.now()
    const answer = await requestIndexing(link, DRIVER)
    console.log(`[indexer] ${answer.outcome} en ${Math.round((Date.now() - started) / 1000)} s`)
    return send(res, 200, answer)
  } finally {
    busy = false
  }
}

async function readJson(req: IncomingMessage): Promise<{ link?: unknown } | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY_BYTES) return null
    chunks.push(chunk as Buffer)
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return typeof value === 'object' && value !== null ? (value as { link?: unknown }) : null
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
