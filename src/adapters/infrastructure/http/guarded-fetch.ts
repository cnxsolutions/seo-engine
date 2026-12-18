// ─────────────────────────────────────────────────────────────────────────────
// Network guard (R12) — the only way to read a page of an unknown site
// docs/cadrage-leads.md R12 (P3)
// ─────────────────────────────────────────────────────────────────────────────
//
// A GET that cannot be steered into the internal network:
//   - http and https only, ports 80 and 443 only, no credentials in the URL;
//   - the address is checked AT CONNECTION TIME, by the lookup the socket
//     itself uses: there is no second resolution a DNS answer with a short TTL
//     could swap (DNS rebinding). A name with a single internal address among
//     its answers is refused whole. An address written in the URL (which skips
//     the lookup) is checked before anything is sent;
//   - redirects are followed one at a time, each hop checked again by the same
//     rules, five at most;
//   - one deadline for the whole chain, and the body is cut at `maxBytes` once
//     decompressed — a compressed bomb stops at the same size as a plain page.
//
// Why not the global fetch: it resolves on its own and follows redirects
// without showing them, so neither check can be put where it holds.

import http, { type IncomingMessage } from 'node:http'
import https from 'node:https'
import { lookup as systemLookup } from 'node:dns/promises'
import { isIP, type LookupFunction } from 'node:net'
import { pipeline, type Readable } from 'node:stream'
import zlib from 'node:zlib'
import { isPublicAddress } from './public-address'

export type BlockedReason = 'scheme' | 'credentials' | 'port' | 'address' | 'redirects'

/** The guard refused the request: nothing was sent to that address. */
export class BlockedRequestError extends Error {
  constructor(message: string, readonly reason: BlockedReason) {
    super(message)
    this.name = 'BlockedRequestError'
  }
}

export interface GuardedResponse {
  /** The URL that answered, after the redirects. */
  url: string
  status: number
  contentType: string | null
  body: string
  /** The body went past `maxBytes` and was cut there. */
  truncated: boolean
}

export interface GuardedFetchOptions {
  /** For the whole chain, redirects included. */
  timeoutMs?: number
  /** Decompressed bytes kept from the body. */
  maxBytes?: number
  maxRedirects?: number
  accept?: string
  userAgent: string
}

export interface ResolvedAddress {
  address: string
  family: number
}

/** What the guard is made of. Production uses the defaults; tests swap them to aim at a local server. */
export interface GuardedFetchDeps {
  resolve(hostname: string): Promise<ResolvedAddress[]>
  isAllowed(address: string): boolean
  ports: readonly number[]
}

export const defaultGuardDeps: GuardedFetchDeps = {
  // getaddrinfo, as any connection of the process: /etc/hosts and Docker's
  // own names (the indexer's among them) are answered — and then refused.
  resolve: (hostname) => systemLookup(hostname, { all: true }),
  isAllowed: isPublicAddress,
  ports: [80, 443],
}

const DEFAULT_TIMEOUT_MS = 10_000
const DEFAULT_MAX_BYTES = 1_000_000
const DEFAULT_MAX_REDIRECTS = 5
const REDIRECTS = new Set([301, 302, 303, 307, 308])

export async function guardedFetch(
  url: string,
  options: GuardedFetchOptions,
  deps: GuardedFetchDeps = defaultGuardDeps,
): Promise<GuardedResponse> {
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS
  const signal = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS)

  let current = checkUrl(url, deps)
  for (let hop = 0; ; hop += 1) {
    const response = await send(current, options, deps, signal)
    const location = response.headers.location
    if (REDIRECTS.has(response.statusCode ?? 0) && location) {
      response.resume()
      if (hop >= maxRedirects) throw new BlockedRequestError(`plus de ${maxRedirects} redirections`, 'redirects')
      current = checkUrl(new URL(location, current).toString(), deps)
      continue
    }
    const { body, truncated } = await readBody(response, options.maxBytes ?? DEFAULT_MAX_BYTES)
    const contentType = response.headers['content-type'] ?? null
    return { url: current.toString(), status: response.statusCode ?? 0, contentType, body: decode(body, contentType), truncated }
  }
}

/** Scheme, credentials, port, and an address written in the URL: everything that can be refused before a lookup. */
function checkUrl(raw: string, deps: GuardedFetchDeps): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new BlockedRequestError('adresse illisible', 'scheme')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new BlockedRequestError(`protocole ${url.protocol} refusé`, 'scheme')
  if (url.username || url.password) throw new BlockedRequestError('identifiants dans l’adresse refusés', 'credentials')
  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80
  if (!deps.ports.includes(port)) throw new BlockedRequestError(`port ${port} refusé`, 'port')
  // The URL parser has already rewritten 0x7f.1 or 2130706433 as 127.0.0.1.
  const literal = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(literal) && !deps.isAllowed(literal)) throw new BlockedRequestError('adresse interne refusée', 'address')
  return url
}

/** The lookup the socket uses: the one and only resolution, checked before it connects. */
function guardedLookup(deps: GuardedFetchDeps): LookupFunction {
  return (hostname, options, callback) => {
    deps.resolve(hostname).then(
      (addresses) => {
        if (addresses.length === 0) {
          callback(Object.assign(new Error(`${hostname} : aucune adresse`), { code: 'ENOTFOUND' }), '', 0)
          return
        }
        if (addresses.some((entry) => !deps.isAllowed(entry.address))) {
          callback(new BlockedRequestError(`${hostname} mène à une adresse interne`, 'address'), '', 0)
          return
        }
        const usable = options.family ? addresses.filter((entry) => entry.family === options.family) : addresses
        if (usable.length === 0) {
          callback(Object.assign(new Error(`${hostname} : aucune adresse IPv${options.family}`), { code: 'ENOTFOUND' }), '', 0)
          return
        }
        // Node asks for every address when it races IPv4 and IPv6 (autoSelectFamily).
        if (options.all) callback(null, usable)
        else callback(null, usable[0].address, usable[0].family)
      },
      (error: unknown) => callback(error as NodeJS.ErrnoException, '', 0),
    )
  }
}

function send(url: URL, options: GuardedFetchOptions, deps: GuardedFetchDeps, signal: AbortSignal): Promise<IncomingMessage> {
  const client = url.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    const request = client.request(
      url,
      {
        method: 'GET',
        // A socket per request, never one kept from a previous host.
        agent: false,
        lookup: guardedLookup(deps),
        signal,
        headers: {
          'User-Agent': options.userAgent,
          Accept: options.accept ?? 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
          'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.5',
          'Accept-Encoding': 'gzip, deflate, br',
        },
      },
      resolve,
    )
    request.on('error', reject)
    request.end()
  })
}

async function readBody(response: IncomingMessage, maxBytes: number): Promise<{ body: Buffer; truncated: boolean }> {
  const source = decompressed(response)
  const chunks: Buffer[] = []
  let size = 0
  let truncated = false
  try {
    for await (const chunk of source as AsyncIterable<Buffer>) {
      if (size + chunk.length > maxBytes) {
        chunks.push(chunk.subarray(0, maxBytes - size))
        size = maxBytes
        truncated = true
        break
      }
      chunks.push(chunk)
      size += chunk.length
    }
  } finally {
    // Stop the download as soon as we have what we keep.
    response.destroy()
    if (source !== response) source.destroy()
  }
  return { body: Buffer.concat(chunks, size), truncated }
}

function decompressed(response: IncomingMessage): Readable {
  const encoding = String(response.headers['content-encoding'] ?? '').trim().toLowerCase()
  const decoder =
    encoding === 'gzip' || encoding === 'x-gzip'
      ? zlib.createGunzip()
      : encoding === 'deflate'
        ? zlib.createInflate()
        : encoding === 'br'
          ? zlib.createBrotliDecompress()
          : null
  if (!decoder) return response
  // pipeline, not pipe: an error or the deadline on the response reaches the reader.
  pipeline(response, decoder, () => {})
  return decoder
}

/** The charset of the Content-Type, else of a <meta> near the top, else UTF-8. */
function decode(body: Buffer, contentType: string | null): string {
  const declared =
    /charset=["']?([\w-]+)/i.exec(contentType ?? '')?.[1] ??
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(body.subarray(0, 2048).toString('latin1'))?.[1] ??
    'utf-8'
  try {
    return new TextDecoder(declared).decode(body)
  } catch {
    return new TextDecoder('utf-8').decode(body)
  }
}
