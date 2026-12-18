import { describe, expect, it } from 'vitest'
import { AfnicUnavailableError } from '@/src/adapters/leads/afnic'
import type { DnsResult } from '@/src/core/domain/leads/domains'
import { collectDomains, COMPANIES_PER_RUN, type CollectDomainsDeps } from './collect-domains'
import type { CollectionSummary } from './collections'
import type { CheckedDomain, UncheckedCompany } from './domains'

// The run of the 18/12 at 11:00 in Paris.
const NOW = new Date('2026-12-18T10:00:00Z')
const WEEK = ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16']

interface Stub extends CollectDomainsDeps {
  listed: Array<[string, CheckedDomain[]]>
  candidates: Array<CheckedDomain & { siren: string }>
  marked: string[]
  finished: Array<[string, CollectionSummary]>
  failed: Array<[string, string]>
  asked: string[][]
  purgedBefore: string[]
  limit: number[]
}

/** The DNS of these tests: `site…` has an address, `mail…` only a mail server, `panne…` no answer, the rest does not exist. */
function dnsOf(domain: string): DnsResult {
  if (domain.startsWith('site') || domain.startsWith('plomberiedulac.')) return 'web'
  if (domain.startsWith('mail')) return 'mail'
  if (domain.startsWith('panne')) return 'unknown'
  return 'absent'
}

function stub(overrides: Partial<CollectDomainsDeps> = {}, done: string[] = WEEK): Stub {
  const stubbed: Stub = {
    listed: [],
    candidates: [],
    marked: [],
    finished: [],
    failed: [],
    asked: [],
    purgedBefore: [],
    limit: [],
    settings: async () => ({ enabled: true, sireneKey: 'cle-sirene' }),
    readRegisteredDomains: async () => ({ domains: ['site-a.fr', 'mail-b.fr', 'rien-c.fr'], unreadable: 1 }),
    checkDomains: async (domains) => {
      stubbed.asked.push([...domains])
      return new Map(domains.map((domain) => [domain, dnsOf(domain)]))
    },
    saveListedDomains: async (day, domains) => {
      stubbed.listed.push([day, [...domains]])
    },
    uncheckedCompanies: async (limit) => {
      stubbed.limit.push(limit)
      return []
    },
    saveCandidateDomains: async (domains) => {
      stubbed.candidates.push(...domains)
    },
    markCompaniesChecked: async (sirens) => {
      stubbed.marked.push(...sirens)
    },
    purgeListedDomains: async (before) => {
      stubbed.purgedBefore.push(before)
      return 0
    },
    doneDaysSince: async () => new Set(done),
    startCollection: async () => {},
    finishCollection: async (day, summary) => {
      stubbed.finished.push([day, summary])
    },
    failCollection: async (day, message) => {
      stubbed.failed.push([day, message])
    },
    now: () => NOW,
    ...overrides,
  }
  return stubbed
}

const company = (siren: string, name: string, city: string | null = 'TROYES'): UncheckedCompany => ({ siren, name, city })

describe('collectDomains — l interrupteur', () => {
  it('ne lit rien, collecte coupee ou sans cle', async () => {
    for (const settings of [{ enabled: false, sireneKey: 'cle' }, { enabled: true, sireneKey: null }]) {
      const s = stub({ settings: async () => settings })
      expect((await collectDomains(s)).status).toBe('off')
      expect(s.asked).toEqual([])
      expect(s.purgedBefore).toEqual([])
    }
  })
})

describe('collectDomains — la liste AFNIC', () => {
  it('lit la veille, verifie chaque domaine dans le DNS, enregistre tout avec son resultat', async () => {
    const s = stub()
    const outcome = await collectDomains(s)
    expect(s.listed).toEqual([
      ['2026-12-17', [{ domain: 'site-a.fr', dns: 'web' }, { domain: 'mail-b.fr', dns: 'mail' }, { domain: 'rien-c.fr', dns: 'absent' }]],
    ])
    expect(s.finished).toEqual([['2026-12-17', { read: 4, kept: 3, excluded: { nom_illisible: 1 } }]])
    expect(outcome).toMatchObject({ status: 'ran', days: [{ day: '2026-12-17', status: 'done', dns: { web: 1, mail: 1, absent: 1, empty: 0, unknown: 0 } }] })
  })

  it('rattrape les jours manques de la semaine, du plus ancien au plus recent', async () => {
    const s = stub({}, ['2026-12-11', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16'])
    await collectDomains(s)
    expect(s.listed.map(([day]) => day)).toEqual(['2026-12-12', '2026-12-17'])
  })

  it('une liste absente marque la journee en echec, sans arreter les autres etapes', async () => {
    const s = stub({
      readRegisteredDomains: async (day) => {
        throw new AfnicUnavailableError(`liste du ${day} absente chez l’AFNIC`, 'absent')
      },
      uncheckedCompanies: async () => [company('912345675', 'SITE TEST')],
    })
    const outcome = await collectDomains(s)
    expect(s.failed).toEqual([['2026-12-17', 'liste du 2026-12-17 absente chez l’AFNIC']])
    expect(outcome).toMatchObject({ candidates: { status: 'done', companies: 1 }, purge: { status: 'done' } })
  })
})

describe('collectDomains — les domaines des entreprises', () => {
  it('essaie les candidats de chaque entreprise et ne garde que ceux qui existent', async () => {
    const s = stub({ uncheckedCompanies: async () => [company('912345675', 'PLOMBERIE DU LAC'), company('912345683', 'INCONNUE AU DNS')] })
    const outcome = await collectDomains(s)

    expect(s.candidates).toEqual([{ domain: 'plomberiedulac.fr', siren: '912345675', dns: 'web' }, { domain: 'plomberiedulac.com', siren: '912345675', dns: 'web' }])
    // Les deux entreprises sont marquees : celle sans domaine aussi.
    expect(s.marked).toEqual(['912345675', '912345683'])
    expect(outcome).toMatchObject({ candidates: { status: 'done', companies: 2, found: 2, withSite: 2, unknown: 0 } })
  })

  it('pose une seule question par domaine, et le premier lu garde un domaine partage', async () => {
    const s = stub({ uncheckedCompanies: async () => [company('912345675', 'SITE COMMUN', null), company('912345683', 'SITE COMMUN', null)] })
    await collectDomains(s)
    const candidateQuestions = s.asked[s.asked.length - 1]
    expect(new Set(candidateQuestions).size).toBe(candidateQuestions.length)
    expect(s.candidates.map((entry) => entry.siren)).toEqual(['912345675', '912345675', '912345675', '912345675'])
  })

  it('un DNS sans reponse ne garde rien, compte l inconnu, et marque quand meme l entreprise', async () => {
    const s = stub({ uncheckedCompanies: async () => [company('912345675', 'PANNE TOTALE', null)] })
    const outcome = await collectDomains(s)
    expect(s.candidates).toEqual([])
    expect(s.marked).toEqual(['912345675'])
    expect(outcome).toMatchObject({ candidates: { found: 0, unknown: 4 } })
  })

  it('borne le nombre d entreprises par passage', async () => {
    const s = stub()
    await collectDomains(s)
    expect(s.limit).toEqual([COMPANIES_PER_RUN])
  })

  it('un echec d enregistrement ne marque aucune entreprise : elles seront reprises', async () => {
    const s = stub({
      uncheckedCompanies: async () => [company('912345675', 'PLOMBERIE DU LAC')],
      saveCandidateDomains: async () => {
        throw new Error('domaines non enregistrés : connexion perdue')
      },
    })
    const outcome = await collectDomains(s)
    expect(s.marked).toEqual([])
    expect(outcome).toMatchObject({ candidates: { status: 'failed', message: 'domaines non enregistrés : connexion perdue' } })
  })
})

describe('collectDomains — la purge', () => {
  it('efface les domaines AFNIC sans entreprise de plus de 60 jours, et son echec n arrete rien', async () => {
    const s = stub()
    await collectDomains(s)
    expect(s.purgedBefore).toEqual(['2026-10-19'])

    const failing = stub({
      purgeListedDomains: async () => {
        throw new Error('domaines non purgés : délai dépassé')
      },
    })
    expect(await collectDomains(failing)).toMatchObject({ status: 'ran', purge: { status: 'failed' }, candidates: { status: 'done' } })
  })
})
