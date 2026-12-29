// The fixture follows the shape documented for /siret in version 3.11, with
// fictitious companies. The recette of P1 replaces it with a recorded answer
// of a real day, once the key exists (docs/cadrage-leads.md § 4.7).

import { describe, expect, it, vi } from 'vitest'
import fixture from './__fixtures__/sirene-siret-creations.json'
import {
  checkSireneKey,
  companyOf,
  creationsQuery,
  establishedQuery,
  readCreations,
  readEstablished,
  searchUrl,
  SIRENE_KEY_HEADER,
  SireneUnavailableError,
  type RawEtablissement,
  type SireneDeps,
} from './sirene'

const DAY = '2026-12-16'

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/** The last page: Sirene repeats the cursor it was given. */
const LAST_PAGE = { header: { statut: 200, message: 'OK', total: 3, curseur: fixture.header.curseurSuivant, curseurSuivant: fixture.header.curseurSuivant }, etablissements: [] }

function deps(...responses: Array<Response | Error>): SireneDeps & { calls: string[]; sleeps: number[] } {
  const calls: string[] = []
  const sleeps: number[] = []
  const queue = [...responses]
  return {
    calls,
    sleeps,
    fetch: vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push(String(url))
      expect((init?.headers as Record<string, string>)[SIRENE_KEY_HEADER]).toBe('cle-sirene')
      const next = queue.shift()
      if (!next) throw new Error('requete inattendue')
      if (next instanceof Error) throw next
      return next
    }) as unknown as typeof fetch,
    sleep: async (ms: number) => {
      sleeps.push(ms)
    },
  }
}

describe('creationsQuery', () => {
  it('lit les sieges traites ce jour-la, crees dans la fenetre de contact', () => {
    expect(creationsQuery(DAY)).toBe(
      'etablissementSiege:true AND dateDernierTraitementUniteLegale:[2026-12-16T00:00:00 TO 2026-12-16T23:59:59] AND dateCreationUniteLegale:[2026-11-16 TO 2027-01-15]',
    )
  })

  it('encode la recherche et le curseur dans l adresse', () => {
    const url = new URL(searchUrl(creationsQuery(DAY), '*'))
    expect(url.origin + url.pathname).toBe('https://api.insee.fr/api-sirene/3.11/siret')
    expect(url.searchParams.get('q')).toBe(creationsQuery(DAY))
    expect(url.searchParams.get('nombre')).toBe('1000')
    expect(url.searchParams.get('curseur')).toBe('*')
  })
})

describe('les cabinets deja installes (P9e)', () => {
  it('lit les sieges actifs d une activite dans un departement, sans la lettre du code, qui change en 2027', () => {
    expect(establishedQuery('69.20', '2A', '2026-09-30')).toBe(
      'etablissementSiege:true AND etatAdministratifUniteLegale:A AND activitePrincipaleUniteLegale:69.20* AND codeCommuneEtablissement:2A* AND dateCreationUniteLegale:[* TO 2026-09-30]',
    )
  })

  it('suit le curseur comme les creations', async () => {
    const given = deps(json(200, fixture), json(200, LAST_PAGE))
    const companies = await readEstablished({ activity: '69.20', department: '10', createdBefore: '2026-09-30' }, 'cle-sirene', given)
    expect(companies).toHaveLength(3)
    expect(new URL(given.calls[0]).searchParams.get('q')).toBe(establishedQuery('69.20', '10', '2026-09-30'))
  })
})

describe('companyOf', () => {
  const [plumber, individual, partial] = fixture.etablissements as RawEtablissement[]

  it('lit le siege, l unite legale et l adresse', () => {
    expect(companyOf(plumber)).toEqual({
      siren: '912345675',
      siret: '91234567500017',
      name: 'PLOMBERIE DU LAC',
      legalCategory: '5499',
      activity: '43.22A',
      activityNomenclature: 'NAFRev2',
      diffusion: 'O',
      administrativeState: 'A',
      createdOn: '2026-12-01',
      address: { street: '12 B RUE DES TANNEURS', postalCode: '10000', city: 'TROYES', cityCode: '10387' },
    })
  })

  it('ne lit jamais le nom d une personne physique (collecte minimale)', () => {
    const company = companyOf(individual)
    expect(company.legalCategory).toBe('1000')
    expect(company.name).toBeNull()
    expect(JSON.stringify(company)).not.toMatch(/EXEMPLE|CAMILLE/)
  })

  it('traite « [ND] » comme une absence', () => {
    const company = companyOf(partial)
    expect(company.diffusion).toBe('P')
    expect(company.name).toBeNull()
    expect(company.address.street).toBeNull()
  })

  it('tolere une fiche sans adresse ni periode', () => {
    expect(companyOf({ siren: '912345675', siret: '91234567500017' })).toMatchObject({
      name: null,
      legalCategory: '',
      diffusion: '',
      address: { street: null, postalCode: null, city: null, cityCode: null },
    })
  })
})

describe('readCreations', () => {
  it('suit le curseur jusqu a ce que Sirene le repete, en espacant les requetes', async () => {
    const given = deps(json(200, fixture), json(200, LAST_PAGE))
    const companies = await readCreations(DAY, 'cle-sirene', given)

    expect(companies.map((company) => company.siren)).toEqual(['912345675', '912345683', '912345691'])
    expect(given.calls).toHaveLength(2)
    expect(new URL(given.calls[1]).searchParams.get('curseur')).toBe(fixture.header.curseurSuivant)
    // 30 requetes par minute : la seconde attend son tour.
    expect(given.sleeps.every((ms) => ms > 0 && ms <= 2_100)).toBe(true)
  })

  it('rend une journee vide sur « Aucun element trouve », sans erreur', async () => {
    const given = deps(json(404, { header: { statut: 404, message: 'Aucun élément trouvé pour q=…' } }))
    expect(await readCreations(DAY, 'cle-sirene', given)).toEqual([])
  })

  it('attend une minute sur un refus de quota, puis reprend', async () => {
    const given = deps(json(429, {}), json(200, fixture), json(200, LAST_PAGE))
    expect(await readCreations(DAY, 'cle-sirene', given)).toHaveLength(3)
    expect(given.sleeps).toContain(61_000)
  })

  it('echoue bruyamment sur un quota qui ne se libere pas', async () => {
    const given = deps(json(429, {}), json(429, {}), json(429, {}))
    await expect(readCreations(DAY, 'cle-sirene', given)).rejects.toMatchObject({ kind: 'quota' })
  })

  it('echoue bruyamment sur une cle refusee, sans reessayer', async () => {
    const given = deps(json(401, {}))
    const error = await readCreations(DAY, 'cle-sirene', given).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(SireneUnavailableError)
    expect(error).toMatchObject({ kind: 'auth' })
    expect(given.calls).toHaveLength(1)
  })

  it('reessaie une fois une coupure reseau, puis abandonne', async () => {
    const recovered = deps(new Error('ECONNRESET'), json(200, fixture), json(200, LAST_PAGE))
    expect(await readCreations(DAY, 'cle-sirene', recovered)).toHaveLength(3)

    const lost = deps(new Error('ECONNRESET'), new Error('ECONNRESET'))
    await expect(readCreations(DAY, 'cle-sirene', lost)).rejects.toMatchObject({ kind: 'network' })
  })

  it('refuse une reponse sans liste d etablissements, et un 404 qui n est pas une recherche vide', async () => {
    await expect(readCreations(DAY, 'cle-sirene', deps(json(200, { header: {} })))).rejects.toMatchObject({ kind: 'format' })
    await expect(readCreations(DAY, 'cle-sirene', deps(json(404, { message: 'Not Found' })))).rejects.toMatchObject({ kind: 'status' })
  })
})

describe('checkSireneKey', () => {
  it('dit si l Insee accepte la cle, la refuse ou limite', async () => {
    expect(await checkSireneKey('cle-sirene', deps(json(200, {})))).toMatchObject({ ok: true })
    expect(await checkSireneKey('cle-sirene', deps(json(403, {})))).toMatchObject({ ok: false, message: expect.stringMatching(/refusée/) })
    expect(await checkSireneKey('cle-sirene', deps(json(429, {})))).toMatchObject({ ok: false, message: expect.stringMatching(/Quota/) })
  })
})
