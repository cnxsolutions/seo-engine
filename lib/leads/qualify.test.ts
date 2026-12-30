import { describe, expect, it } from 'vitest'
import type { SiteReading } from '@/src/adapters/leads/site-reader'
import { DEFAULT_PRIORITY_ACTIVITIES, type CompanyToQualify, type Prospect } from '@/src/core/domain/leads/qualification'
import { QUALIFY_BATCH, qualifyProspects, SITES_PER_RUN, type QualifyDeps } from './qualify'
import type { OwnedReading, StoredSiteReading, UnreadDomain } from './sites'

const A = '912345675'
const B = '880000013'

interface Stub extends QualifyDeps {
  saved: StoredSiteReading[][]
  written: Array<{ prospects: Prospect[]; settled: string[] }>
  limits: number[]
  afters: Array<string | null>
}

const nothing: SiteReading = { siteClass: 'aucun', siteUrl: null, sirensFound: [], email: null, nameSeen: null, addressSeen: null }

function owned(domain: string, overrides: Partial<OwnedReading> = {}): OwnedReading {
  return {
    domain,
    siren: null,
    dns: 'web',
    registeredOn: null,
    readAt: '2026-12-19T01:30:00Z',
    siteClass: 'faible',
    siteUrl: `https://${domain}/`,
    sirensFound: [],
    email: null,
    emailPage: null,
    nameSeen: null,
    addressSeen: null,
    ...overrides,
  }
}

const company = (siren: string, activity = '43.22A'): CompanyToQualify => ({ siren, activity, createdOn: '2026-12-16', reviewedOn: null, establishedOn: null })

function stub(overrides: Partial<QualifyDeps> = {}): Stub {
  const stubbed: Stub = {
    saved: [],
    written: [],
    limits: [],
    afters: [],
    settings: async () => ({ enabled: true, sireneKey: 'cle' }),
    priorityActivities: async () => DEFAULT_PRIORITY_ACTIVITIES,
    unreadDomains: async (limit) => {
      stubbed.limits.push(limit)
      return []
    },
    readSite: async () => nothing,
    saveReadings: async (readings) => {
      stubbed.saved.push([...readings])
      return []
    },
    companiesToQualify: async (after) => {
      stubbed.afters.push(after)
      return []
    },
    readingsFor: async () => [],
    clientHosts: async () => new Set(),
    opposedSirens: async () => new Set(),
    opposedEmails: async () => new Set(),
    saveProspects: async (prospects, settled) => {
      stubbed.written.push({ prospects: [...prospects], settled: [...settled] })
    },
    ...overrides,
  }
  return stubbed
}

describe('qualifyProspects — l interrupteur', () => {
  it('ne lit rien, collecte coupee ou sans cle', async () => {
    for (const settings of [{ enabled: false, sireneKey: 'cle' }, { enabled: true, sireneKey: null }]) {
      const s = stub({ settings: async () => settings })
      expect((await qualifyProspects(s)).status).toBe('off')
      expect(s.limits).toEqual([])
      expect(s.afters).toEqual([])
    }
  })
})

describe('qualifyProspects — la lecture des sites', () => {
  const domains: UnreadDomain[] = [
    { domain: 'plomberie-dulac.fr', company: { name: 'PLOMBERIE DULAC', street: '12 RUE DU MOULIN', postalCode: '10000', city: 'TROYES' } },
    { domain: 'nouveau-sans-siren.fr', company: null },
    { domain: 'nouveau-avec-siren.fr', company: null },
  ]
  const readings: Record<string, SiteReading> = {
    'plomberie-dulac.fr': { siteClass: 'correct', siteUrl: 'https://plomberie-dulac.fr/', sirensFound: [A], email: { email: 'contact@plomberie-dulac.fr', page: 'https://plomberie-dulac.fr/mentions-legales' }, nameSeen: true, addressSeen: true },
    'nouveau-sans-siren.fr': { siteClass: 'faible', siteUrl: 'https://nouveau-sans-siren.fr/', sirensFound: [], email: { email: 'jean@nouveau-sans-siren.fr', page: 'https://nouveau-sans-siren.fr/' }, nameSeen: null, addressSeen: null },
    'nouveau-avec-siren.fr': { siteClass: null, siteUrl: null, sirensFound: [B], email: { email: 'contact@nouveau-avec-siren.fr', page: 'https://nouveau-avec-siren.fr/contact' }, nameSeen: null, addressSeen: null },
  }

  it('lit au plus le plafond de la nuit, enregistre chaque lecture et compte les classes', async () => {
    const asked: Array<[string, UnreadDomain['company']]> = []
    const s = stub({
      unreadDomains: async (limit) => {
        s.limits.push(limit)
        return domains
      },
      readSite: async (domain, owner) => {
        asked.push([domain, owner])
        return readings[domain]
      },
    })
    const outcome = await qualifyProspects(s)
    expect(s.limits).toEqual([SITES_PER_RUN])
    expect(asked).toEqual(domains.map((entry) => [entry.domain, entry.company]))
    expect(outcome).toMatchObject({
      reading: { status: 'done', read: 3, withSiren: 2, withEmail: 2, classes: { correct: 1, faible: 1, inconnu: 1, aucun: 0 } },
    })
  })

  it('ne garde pas l adresse d un domaine AFNIC qui ne declare aucun SIREN (collecte minimale)', async () => {
    const s = stub({ unreadDomains: async () => domains, readSite: async (domain) => readings[domain] })
    await qualifyProspects(s)
    const byDomain = new Map(s.saved.flat().map((entry) => [entry.domain, entry]))
    expect(byDomain.get('plomberie-dulac.fr')).toMatchObject({
      email: 'contact@plomberie-dulac.fr',
      emailPage: 'https://plomberie-dulac.fr/mentions-legales',
      nameSeen: true,
      addressSeen: true,
    })
    expect(byDomain.get('nouveau-sans-siren.fr')).toMatchObject({ email: null, emailPage: null })
    expect(byDomain.get('nouveau-avec-siren.fr')).toMatchObject({ email: 'contact@nouveau-avec-siren.fr', sirensFound: [B] })
  })

  it('un lecteur qui leve une erreur ne perd que son domaine', async () => {
    const s = stub({
      unreadDomains: async () => domains,
      readSite: async (domain) => {
        if (domain === 'plomberie-dulac.fr') throw new Error('bogue')
        return readings[domain]
      },
    })
    expect(await qualifyProspects(s)).toMatchObject({ reading: { status: 'done', read: 3 } })
    expect(s.saved.flat().find((entry) => entry.domain === 'plomberie-dulac.fr')).toMatchObject({ siteClass: 'aucun' })
  })

  it('une lecture refusee par la base se compte a part, et n arrete rien', async () => {
    const s = stub({
      unreadDomains: async () => domains,
      readSite: async (domain) => readings[domain],
      saveReadings: async () => ['plomberie-dulac.fr'],
    })
    expect(await qualifyProspects(s)).toMatchObject({
      reading: { status: 'done', read: 3, refused: 1, withSiren: 1, withEmail: 1, classes: { correct: 0, faible: 1, inconnu: 1 } },
    })
  })

  it('un enregistrement qui echoue arrete la lecture, pas la qualification', async () => {
    const s = stub({
      unreadDomains: async () => domains,
      saveReadings: async () => {
        throw new Error('lectures non enregistrées : connexion perdue')
      },
      companiesToQualify: async (after) => (after === null ? [company(A)] : []),
    })
    expect(await qualifyProspects(s)).toMatchObject({
      reading: { status: 'failed', read: 0, message: 'lectures non enregistrées : connexion perdue' },
      qualifying: { status: 'done', prospects: 1 },
    })
  })
})

describe('qualifyProspects — un prospect par entreprise', () => {
  it('ecrit le prospect de chaque entreprise, et regle sans prospect les clientes et les opposees', async () => {
    const s = stub({
      companiesToQualify: async (after) => (after === null ? [company(A), company(B), company('732829320')] : []),
      readingsFor: async () => [
        owned('dulac.fr', { siren: A, sirensFound: [A], email: 'contact@dulac.fr', emailPage: 'https://dulac.fr/mentions-legales' }),
        owned('client.fr', { siren: '732829320', sirensFound: ['732829320'] }),
      ],
      clientHosts: async () => new Set(['client.fr']),
      opposedSirens: async () => new Set([B]),
    })
    const outcome = await qualifyProspects(s)
    expect(s.written).toHaveLength(1)
    expect(s.written[0].settled).toEqual([B, '732829320'])
    expect(s.written[0].prospects).toEqual([
      expect.objectContaining({ siren: A, domain: 'dulac.fr', match: 'siren', siteClass: 'faible', email: 'contact@dulac.fr', score: 70 }),
    ])
    expect(outcome).toMatchObject({ qualifying: { status: 'done', prospects: 1, proven: 1, withEmail: 1, clients: 1, opposed: 1, waiting: 0 } })
  })

  it('un site qui declare le SIREN d une entreprise compte pour elle, meme essaye pour une autre', async () => {
    const s = stub({
      companiesToQualify: async (after) => (after === null ? [company(B)] : []),
      readingsFor: async () => [owned('trouve-par-afnic.fr', { siren: null, sirensFound: [B], registeredOn: '2026-12-15' })],
    })
    await qualifyProspects(s)
    expect(s.written[0].prospects[0]).toMatchObject({ siren: B, domain: 'trouve-par-afnic.fr', match: 'siren' })
  })

  it('attend la nuit suivante quand un site de l entreprise n est pas encore lu', async () => {
    const s = stub({
      companiesToQualify: async (after) => (after === null ? [company(A)] : []),
      readingsFor: async () => [owned('pas-encore-lu.fr', { siren: A, readAt: null, siteClass: null })],
    })
    expect(await qualifyProspects(s)).toMatchObject({ qualifying: { prospects: 0, waiting: 1 } })
    expect(s.written).toEqual([{ prospects: [], settled: [] }])
  })

  it('retire une adresse qui est sur la liste d opposition, et garde le prospect', async () => {
    const s = stub({
      companiesToQualify: async (after) => (after === null ? [company(A)] : []),
      readingsFor: async () => [owned('dulac.fr', { siren: A, sirensFound: [A], email: 'jean@dulac.fr', emailPage: 'https://dulac.fr/contact' })],
      opposedEmails: async (emails) => new Set(emails),
    })
    await qualifyProspects(s)
    expect(s.written[0].prospects[0]).toMatchObject({ siren: A, domain: 'dulac.fr', email: null, emailPage: null })
  })

  it('avance par SIREN, lot apres lot, et s arrete au premier lot incomplet', async () => {
    const full = Array.from({ length: QUALIFY_BATCH }, (_, i) => company(String(100_000_000 + i)))
    const s = stub({
      companiesToQualify: async (after) => {
        s.afters.push(after)
        return after === null ? full : [company('999999999')]
      },
    })
    await qualifyProspects(s)
    expect(s.afters).toEqual([null, full[full.length - 1].siren])
    expect(s.written.map((batch) => batch.prospects.length)).toEqual([QUALIFY_BATCH, 1])
  })

  it('une lecture de la base qui echoue arrete la qualification et le dit', async () => {
    const s = stub({
      companiesToQualify: async () => {
        throw new Error('entreprises illisibles : délai dépassé')
      },
    })
    expect(await qualifyProspects(s)).toMatchObject({ qualifying: { status: 'failed', message: 'entreprises illisibles : délai dépassé' } })
  })
})
