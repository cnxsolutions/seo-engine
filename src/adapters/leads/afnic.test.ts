import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AfnicUnavailableError, dailyListUrl, parseDailyList, readRegisteredDomains, type AfnicDeps } from './afnic'

// The real header of 20261216_CREA_fr.txt (read on 18/12/2026), with invented names.
const FIXTURE = readFileSync(join(__dirname, '__fixtures__', 'afnic-20261216-crea-fr.txt'), 'utf8')

function deps(...responses: Array<Response | Error>): AfnicDeps & { calls: string[] } {
  const calls: string[] = []
  const queue = [...responses]
  return {
    calls,
    fetch: (async (url: string | URL | Request) => {
      calls.push(String(url))
      const next = queue.shift()
      if (!next) throw new Error('requete inattendue')
      if (next instanceof Error) throw next
      return next
    }) as typeof fetch,
    sleep: async () => {},
  }
}

const text = (body: string, type = 'text/plain') => new Response(body, { status: 200, headers: { 'content-type': type } })

describe('dailyListUrl', () => {
  it('nomme le fichier du jour comme l AFNIC', () => {
    expect(dailyListUrl('2026-12-16')).toBe('https://www.afnic.fr/wp-media/ftp/domaineTLD_Afnic/20261216_CREA_fr.txt')
  })
})

describe('parseDailyList', () => {
  it('garde les .fr valides entre #BOF et #EOF, en minuscules, sans doublon, et compte le reste', () => {
    expect(parseDailyList(FIXTURE, '2026-12-16')).toEqual({
      domains: ['plomberie-du-lac-exemple.fr', 'toitures-lambert-exemple.fr', 'xn--boulangerie-crme-exemple-bnb.fr', 'electricite-durand-exemple.fr'],
      // « pas un domaine », « -mauvais-exemple.fr », « domaine-exemple.com »
      unreadable: 3,
    })
  })

  it('accepte des fins de ligne Windows', () => {
    expect(parseDailyList(FIXTURE.replaceAll('\n', '\r\n'), '2026-12-16').domains).toHaveLength(4)
  })

  it('refuse la liste d un autre jour que celui demande', () => {
    expect(() => parseDailyList(FIXTURE, '2026-12-15')).toThrow(/du 2026-12-16, attendue du 2026-12-15/)
  })

  it('refuse une liste coupee ou sans en-tete : une journee partielle n est pas une journee', () => {
    expect(() => parseDailyList(FIXTURE.replace('#EOF', ''), '2026-12-16')).toThrow(AfnicUnavailableError)
    expect(() => parseDailyList(FIXTURE.replace('#BOF', ''), '2026-12-16')).toThrow(/incomplète/)
    expect(() => parseDailyList('#BOF\nabc.fr\n#EOF\n', '2026-12-16')).toThrow(/sans date/)
  })

  it('une journee sans aucun enregistrement est une liste vide, pas une erreur', () => {
    expect(parseDailyList('# Création : 16/12/2026 / Create : 12/16/2026\n#BOF\n#EOF\n', '2026-12-16')).toEqual({ domains: [], unreadable: 0 })
  })
})

describe('readRegisteredDomains', () => {
  it('lit la liste du jour', async () => {
    const d = deps(text(FIXTURE))
    expect((await readRegisteredDomains('2026-12-16', d)).domains).toHaveLength(4)
    expect(d.calls).toEqual([dailyListUrl('2026-12-16')])
  })

  it('un jour absent (404, page HTML) est une erreur nommee, pas une liste vide', async () => {
    const missing = new Response('<!DOCTYPE html><html>…</html>', { status: 404, headers: { 'content-type': 'text/html; charset=UTF-8' } })
    await expect(readRegisteredDomains('2026-12-17', deps(missing))).rejects.toMatchObject({ kind: 'absent' })
  })

  it('refuse une page HTML servie en 200', async () => {
    await expect(readRegisteredDomains('2026-12-16', deps(text('<html></html>', 'text/html')))).rejects.toMatchObject({ kind: 'format' })
  })

  it('reessaie une fois apres une coupure reseau, puis abandonne', async () => {
    expect((await readRegisteredDomains('2026-12-16', deps(new Error('ECONNRESET'), text(FIXTURE)))).domains).toHaveLength(4)
    await expect(readRegisteredDomains('2026-12-16', deps(new Error('ECONNRESET'), new Error('ECONNRESET')))).rejects.toMatchObject({ kind: 'network' })
  })

  it('une erreur du serveur est nommee', async () => {
    await expect(readRegisteredDomains('2026-12-16', deps(new Response('', { status: 503 })))).rejects.toMatchObject({ kind: 'status' })
  })
})
