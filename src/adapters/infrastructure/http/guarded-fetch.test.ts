import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import zlib from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BlockedRequestError, guardedFetch, type BlockedReason, type GuardedFetchDeps } from './guarded-fetch'
import { isPublicAddress } from './public-address'

// A real server on 127.0.0.1 plays « a site of the Internet »: the test policy
// lets that one address through, and nothing else the real policy refuses.
// The names below resolve through a fake DNS: `public.test` to the server,
// the others to internal addresses that must never be reached.

const UA = 'CNXBot-test/1.0'
let server: Server
let port = 0
let origin = ''
const hostsSeen: string[] = []

const FAKE_DNS: Record<string, string[]> = {
  'public.test': ['127.0.0.1'],
  'internal.test': ['10.0.0.1'],
  'indexer.test': ['172.18.0.3'],
  'mixed.test': ['127.0.0.1', '192.168.1.1'],
  'v6-local.test': ['fd00::1'],
}

function testDeps(): GuardedFetchDeps {
  return {
    resolve: async (hostname) => (FAKE_DNS[hostname] ?? []).map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
    isAllowed: (address) => address === '127.0.0.1' || isPublicAddress(address),
    ports: [port],
  }
}

const fetchTest = (path: string, extra: { timeoutMs?: number; maxBytes?: number } = {}) =>
  guardedFetch(`${origin}${path}`, { userAgent: UA, ...extra }, testDeps())

async function expectBlocked(promise: Promise<unknown>, reason: BlockedReason): Promise<void> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  )
  expect(error).toBeInstanceOf(BlockedRequestError)
  expect((error as BlockedRequestError).reason).toBe(reason)
}

beforeAll(async () => {
  server = createServer((request, response) => {
    hostsSeen.push(String(request.headers.host))
    const redirect = (location: string) => {
      response.writeHead(302, { Location: location })
      response.end()
    }
    const path = request.url ?? '/'
    if (path === '/page') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      response.end(`<p>Bonjour, ${request.headers['user-agent']}</p>`)
    } else if (path === '/latin1') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=iso-8859-1' })
      response.end(Buffer.from('<p>Société générale</p>', 'latin1'))
    } else if (path === '/meta-latin1') {
      response.writeHead(200, { 'Content-Type': 'text/html' })
      response.end(Buffer.from('<meta charset="iso-8859-1"><p>Électricité</p>', 'latin1'))
    } else if (path.startsWith('/chain/')) {
      const left = Number(path.slice('/chain/'.length))
      redirect(left > 0 ? `/chain/${left - 1}` : '/page')
    } else if (path === '/loop') {
      redirect('/loop')
    } else if (path === '/to-relative') {
      redirect('/page')
    } else if (path === '/to-internal-name') {
      redirect(`http://internal.test:${port}/`)
    } else if (path === '/to-internal-ip') {
      redirect(`http://10.0.0.1:${port}/`)
    } else if (path === '/to-metadata') {
      redirect(`http://169.254.169.254:${port}/latest/meta-data/`)
    } else if (path === '/to-ipv6-loopback') {
      redirect(`http://[::1]:${port}/`)
    } else if (path === '/to-loopback-in-hex') {
      redirect(`http://0x7f.0.0.2:${port}/`)
    } else if (path === '/to-ftp') {
      redirect('ftp://public.test/fichier')
    } else if (path === '/to-other-port') {
      redirect('http://public.test:8080/')
    } else if (path === '/big') {
      response.writeHead(200, { 'Content-Type': 'text/html' })
      response.end('a'.repeat(3_000_000))
    } else if (path === '/gzip-bomb') {
      response.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' })
      response.end(zlib.gzipSync(Buffer.alloc(10_000_000, 'a')))
    } else if (path === '/brotli') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Encoding': 'br' })
      response.end(zlib.brotliCompressSync(Buffer.from('<p>compressé</p>')))
    } else if (path === '/slow') {
      response.writeHead(200, { 'Content-Type': 'text/html' })
      response.write('<p>debut')
      // Never ends: only the deadline stops it.
    } else if (path === '/not-found') {
      response.writeHead(404, { 'Content-Type': 'text/html' })
      response.end('<p>introuvable</p>')
    } else {
      response.writeHead(200, { 'Content-Type': 'text/html' })
      response.end('<p>racine</p>')
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
  origin = `http://public.test:${port}`
})

afterAll(async () => {
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

describe('guardedFetch — un site public', () => {
  it('lit la page, avec son statut, son type et l URL qui a repondu', async () => {
    const response = await fetchTest('/page')
    expect(response).toMatchObject({ url: `${origin}/page`, status: 200, contentType: 'text/html; charset=utf-8', truncated: false })
    expect(response.body).toBe(`<p>Bonjour, ${UA}</p>`)
  })

  it('rend aussi une page d erreur, sans la prendre pour un refus', async () => {
    expect(await fetchTest('/not-found')).toMatchObject({ status: 404, body: '<p>introuvable</p>' })
  })

  it('suit les redirections une a une, relatives comprises', async () => {
    expect((await fetchTest('/chain/3')).url).toBe(`${origin}/page`)
    expect((await fetchTest('/to-relative')).url).toBe(`${origin}/page`)
  })

  it('decode le latin-1 annonce par l en-tete ou par la page', async () => {
    expect((await fetchTest('/latin1')).body).toContain('Société générale')
    expect((await fetchTest('/meta-latin1')).body).toContain('Électricité')
  })

  it('decompresse le brotli', async () => {
    expect((await fetchTest('/brotli')).body).toBe('<p>compressé</p>')
  })
})

describe('guardedFetch — les plafonds', () => {
  it('coupe le corps a la taille maximale', async () => {
    const response = await fetchTest('/big', { maxBytes: 1_000 })
    expect(response.body).toHaveLength(1_000)
    expect(response.truncated).toBe(true)
  })

  it('coupe une bombe gzip a la meme taille, une fois decompressee', async () => {
    const response = await fetchTest('/gzip-bomb', { maxBytes: 1_000 })
    expect(response.body).toBe('a'.repeat(1_000))
    expect(response.truncated).toBe(true)
  })

  it('abandonne une reponse qui ne finit jamais, au bout du delai', async () => {
    await expect(fetchTest('/slow', { timeoutMs: 300 })).rejects.toThrow()
  })

  it('refuse une sixieme redirection', async () => {
    await expectBlocked(fetchTest('/chain/5'), 'redirects')
    await expectBlocked(fetchTest('/loop'), 'redirects')
  })
})

describe('guardedFetch — les redirections vers l interieur (R12)', () => {
  it.each([
    ['/to-internal-name', 'un nom qui mene a 10.0.0.1'],
    ['/to-internal-ip', 'une adresse 10.0.0.1 ecrite'],
    ['/to-metadata', 'les metadonnees de l hebergeur'],
    ['/to-ipv6-loopback', 'le bouclage IPv6'],
    ['/to-loopback-in-hex', 'le bouclage ecrit en hexadecimal'],
  ])('refuse %s (%s)', async (path) => {
    await expectBlocked(fetchTest(path), 'address')
  })

  it('refuse un autre protocole et un autre port', async () => {
    await expectBlocked(fetchTest('/to-ftp'), 'scheme')
    await expectBlocked(fetchTest('/to-other-port'), 'port')
  })
})

describe('guardedFetch — les noms qui menent a l interieur (R12)', () => {
  it.each([['internal.test'], ['indexer.test'], ['v6-local.test']])('refuse %s', async (host) => {
    await expectBlocked(guardedFetch(`http://${host}:${port}/page`, { userAgent: UA }, testDeps()), 'address')
  })

  it('refuse un nom dont une seule adresse est interne, sans rien lui envoyer', async () => {
    const before = hostsSeen.length
    await expectBlocked(guardedFetch(`http://mixed.test:${port}/page`, { userAgent: UA }, testDeps()), 'address')
    expect(hostsSeen.slice(before).filter((host) => host.startsWith('mixed.test'))).toEqual([])
  })

  it('refuse des identifiants dans l adresse', async () => {
    await expectBlocked(guardedFetch(`http://moi:secret@public.test:${port}/page`, { userAgent: UA }, testDeps()), 'credentials')
  })

  it('un nom sans adresse est une panne, pas un refus', async () => {
    await expect(guardedFetch(`http://absent.test:${port}/`, { userAgent: UA }, testDeps())).rejects.toMatchObject({ code: 'ENOTFOUND' })
  })
})

describe('guardedFetch — la garde de production, sans aucune connexion', () => {
  it.each([
    ['http://localhost/'],
    ['http://127.0.0.1/'],
    ['http://[::1]/'],
    ['http://0x7f.1/'],
    ['http://2130706433/'],
    ['http://169.254.169.254/latest/meta-data/'],
    ['http://10.0.0.1/'],
    ['http://172.17.0.1/'],
    ['http://192.168.0.1/'],
    ['http://[fd00::1]/'],
    ['http://[::ffff:127.0.0.1]/'],
  ])('refuse %s', async (url) => {
    await expectBlocked(guardedFetch(url, { userAgent: UA }), 'address')
  })

  it.each([
    ['file:///etc/passwd', 'scheme'],
    ['gopher://exemple.fr/', 'scheme'],
    ['http://exemple.fr:22/', 'port'],
    ['https://exemple.fr:8443/', 'port'],
    ['pas une adresse', 'scheme'],
  ] as const)('refuse %s', async (url, reason) => {
    await expectBlocked(guardedFetch(url, { userAgent: UA }), reason)
  })
})
