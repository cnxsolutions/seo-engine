import { describe, expect, it } from 'vitest'
import type { PhoneTestResult } from '@/src/adapters/leads/pagespeed'
import type { SiteObservation } from '@/src/core/domain/leads/audit'
import { AUDIT_SAVE_BATCH, buildAudits, type AuditDeps, type LeadToAudit, type NewAudit } from './audits'
import type { LeadStanding } from './standing-store'

// The run of the 20/12 at 1 h 30 in Paris.
const NOW = new Date('2026-12-20T00:30:00Z')

const OBSERVATION: SiteObservation = {
  state: 'open', announcement: null,
  siteUrl: 'https://plomberie-du-lac.fr/',
  https: true,
  responseMs: 500,
  title: 'Plombier à Troyes — Plomberie du Lac',
  titleSaysMore: true,
  metaDescription: '',
  wordCount: 420,
  internalPages: 6,
  sitemapPages: null,
  hasViewport: true,
  robotsNoindex: false,
  phoneTappable: null,
}

const lead = (n: number, siteUrl = `https://site-${n}.fr/`): LeadToAudit => ({
  leadId: `lead-${n}`,
  domain: `site-${n}.fr`,
  siteUrl,
  activity: null,
})

const ALPHA = { name: 'Alpha', rating: 5, reviews: 130, website: 'https://alpha.test/?utm_source=gmb&ville=3#avis', rank: 1 }
const ABSENT: LeadStanding = { audience: 'local', products: [], google: null, outcome: 'absent', trade: 'plombier', town: 'Troyes', query: 'plombier Troyes', searchKey: 'plombier troyes', rank: null, resultsRead: 57, own: null, competitor: ALPHA, leaders: [ALPHA], readOn: '2026-12-19' }
const phone = (speed: number): PhoneTestResult => ({ ok: true, test: { speed, accessibility: 100, quality: 100, seo: 100, mainContentMs: 2_000 } })

function stub(overrides: Partial<AuditDeps> = {}) {
  const saved: NewAudit[][] = []
  const asked: Array<{ today: string; limit: number }> = []
  let tokens = 0
  const deps: AuditDeps = {
    settings: async () => ({ enabled: true, sireneKey: 'cle' }),
    leadsToAudit: async (today, limit) => {
      asked.push({ today, limit })
      return [lead(1), lead(2, 'https://ferme.fr/')]
    },
    standingsOf: async () => new Map(),
    demandOf: async () => new Map(),
    pageSpeedKey: async () => null,
    testOnPhone: async () => {
      throw new Error('aucun test sans cle')
    },
    auditSite: async (siteUrl) => (siteUrl === 'https://ferme.fr/' ? null : { ...OBSERVATION, siteUrl }),
    auditShop: async () => null,
    saveAudits: async (audits) => {
      saved.push([...audits])
    },
    newToken: () => `jeton-${++tokens}`,
    now: () => NOW,
    ...overrides,
  }
  return { deps, saved, asked }
}

describe('buildAudits — l interrupteur', () => {
  it('n audite rien, collecte coupee ou sans cle', async () => {
    for (const settings of [{ enabled: false, sireneKey: 'cle' }, { enabled: true, sireneKey: null }]) {
      const { deps, asked } = stub({ settings: async () => settings })
      expect((await buildAudits(deps)).status).toBe('off')
      expect(asked).toEqual([])
    }
  })
})

describe('buildAudits — les audits de la nuit (AUD-1)', () => {
  it('fige le rapport de chaque site lu, avec deux jetons distincts', async () => {
    const { deps, saved, asked } = stub()
    expect(await buildAudits(deps)).toEqual({ status: 'done', audited: 1, unreadable: 1, tested: 0, testProblem: null })
    expect(asked).toEqual([{ today: '2026-12-20', limit: expect.any(Number) }])
    expect(saved).toHaveLength(1)
    const [audit] = saved[0]
    expect(audit).toMatchObject({ leadId: 'lead-1', domain: 'site-1.fr', token: 'jeton-1', unsubscribeToken: 'jeton-2' })
    expect(audit.report).toMatchObject({ version: 2, siteUrl: 'https://site-1.fr/', readOn: '2026-12-20', place: null, rival: null, test: null })
    expect(audit.report.seen).toEqual({ title: 'Plombier à Troyes — Plomberie du Lac', description: '' })
    expect(audit.report.checks.find((check) => check.id === 'description')?.verdict).toBe('warn')
  })

  it('enregistre par lots, et une lecture qui jette ne coute que son site', async () => {
    const leads = Array.from({ length: AUDIT_SAVE_BATCH + 3 }, (_, i) => lead(i))
    const { deps, saved } = stub({
      leadsToAudit: async () => leads,
      auditSite: async (siteUrl) => {
        if (siteUrl === 'https://site-5.fr/') throw new Error('bogue')
        return { ...OBSERVATION, siteUrl }
      },
    })
    expect(await buildAudits(deps)).toMatchObject({ status: 'done', audited: AUDIT_SAVE_BATCH + 2, unreadable: 1 })
    expect(saved.map((batch) => batch.length)).toEqual([AUDIT_SAVE_BATCH - 1, 3])
  })

  it('un lot non enregistre arrete la nuit et le dit', async () => {
    const { deps } = stub({
      saveAudits: async () => {
        throw new Error('audits non enregistrés : connexion perdue')
      },
    })
    expect(await buildAudits(deps)).toEqual({ status: 'failed', audited: 0, message: 'audits non enregistrés : connexion perdue' })
  })
})

describe('buildAudits — un site en preparation (P10)', () => {
  const WAITING: SiteObservation = { ...OBSERVATION, state: 'announced', announcement: 'bientôt en ligne', wordCount: 12 }
  const night = async (sites: Record<string, SiteObservation>) => {
    const tested: string[] = []
    const { deps, saved } = stub({
      leadsToAudit: async () => [{ ...lead(1), activity: '43.22A' }],
      standingsOf: async () => new Map([['lead-1', ABSENT]]),
      pageSpeedKey: async () => 'cle',
      testOnPhone: async (url) => {
        tested.push(url)
        return phone(80)
      },
      auditSite: async (siteUrl) => ({ ...(siteUrl.startsWith('https://alpha.test') ? (sites.rival ?? OBSERVATION) : WAITING), siteUrl }),
    })
    await buildAudits(deps)
    return { report: saved[0][0].report, tested }
  }

  it('garde ses mots, l outil de son metier et son concurrent, sans tester une page d attente', async () => {
    const { report, tested } = await night({})
    expect(report).toMatchObject({ checks: [], test: null, launch: { announced: 'bientôt en ligne', tool: 'jobs' }, rival: { name: 'Alpha', pages: 7 } })
    expect(tested).toEqual([])
  })

  it('les pages d un concurrent qui se prepare aussi ne se comptent pas', async () => {
    expect((await night({ rival: WAITING })).report.rival).toMatchObject({ pages: null })
  })
})

describe('buildAudits — le concurrent et le test de Google (P9b)', () => {
  const placed = (standing: LeadStanding, overrides: Partial<AuditDeps> = {}) =>
    stub({ leadsToAudit: async () => [lead(1)], standingsOf: async () => new Map([['lead-1', standing]]), pageSpeedKey: async () => 'CLE', ...overrides })

  it('lit et teste les deux sites, sans les marques de campagne', async () => {
    const read: string[] = []
    const tested: string[] = []
    const { deps, saved } = placed(ABSENT, {
      auditSite: async (siteUrl) => {
        read.push(siteUrl)
        return { ...OBSERVATION, siteUrl, sitemapPages: siteUrl.includes('alpha') ? 55 : null }
      },
      testOnPhone: async (siteUrl, apiKey) => {
        tested.push(`${apiKey} ${siteUrl}`)
        return phone(siteUrl.includes('alpha') ? 72 : 86)
      },
    })
    expect(await buildAudits(deps)).toEqual({ status: 'done', audited: 1, unreadable: 0, tested: 1, testProblem: null })
    expect(read).toEqual(['https://site-1.fr/', 'https://alpha.test/?ville=3'])
    expect(tested).toEqual(['CLE https://site-1.fr/', 'CLE https://alpha.test/?ville=3'])
    expect(saved[0][0].report).toMatchObject({ place: { outcome: 'absent', query: 'plombier Troyes' }, rival: { name: 'Alpha', pages: 55, test: { speed: 72 } }, test: { speed: 86 } })
  })

  it('un concurrent illisible ou un test refuse ne coute que son bloc, et la raison se dit', async () => {
    const { deps, saved } = placed(ABSENT, {
      auditSite: async (siteUrl) => {
        if (siteUrl.includes('alpha')) throw new Error('bogue')
        return { ...OBSERVATION, siteUrl }
      },
      testOnPhone: async () => ({ ok: false, reason: 'Quota de PageSpeed atteint' }),
    })
    expect(await buildAudits(deps)).toEqual({ status: 'done', audited: 1, unreadable: 0, tested: 0, testProblem: 'Quota de PageSpeed atteint' })
    expect(saved[0][0].report).toMatchObject({ rival: { name: 'Alpha', pages: null, test: null }, test: null })
  })

  it('garde le nombre de recherches lu pour la sienne, et pas celui d une autre (P9d)', async () => {
    const demand = { low: 100, high: 1_000, readOn: '2026-12-19' }
    const asked: string[][] = []
    const { deps, saved } = placed(ABSENT, {
      testOnPhone: async () => phone(90),
      demandOf: async (keys) => {
        asked.push([...keys])
        return new Map([['plombier troyes', demand], ['plombier brest', { ...demand, high: 10_000 }]])
      },
    })
    await buildAudits(deps)
    expect(asked).toEqual([['plombier troyes']])
    expect(saved[0][0].report.demand).toEqual(demand)

    const other = placed({ ...ABSENT, searchKey: 'couvreur troyes' }, { testOnPhone: async () => phone(90), demandOf: async () => new Map([['plombier troyes', demand]]) })
    await buildAudits(other.deps)
    expect(other.saved[0][0].report.demand).toBeNull()
  })

  it('sans recherche sur Google Maps, pas de place ni de concurrent', async () => {
    const { deps, saved } = placed({ ...ABSENT, outcome: 'online', query: null, competitor: null, leaders: [] }, { testOnPhone: async () => phone(90) })
    await buildAudits(deps)
    expect(saved[0][0].report).toMatchObject({ place: null, rival: null, test: { speed: 90 } })
  })
})

describe('buildAudits — une boutique en ligne (P9f)', () => {
  const RIVAL = { rank: 2, host: 'atelier-des-laques.example', url: 'https://atelier-des-laques.example/collections/laque-satinee', kind: 'specialist' as const }
  const SEARCHED: LeadStanding = {
    ...ABSENT, audience: 'shop', outcome: 'unlisted', trade: null, town: null, products: ['laque satinée'], query: 'laque satinée', searchKey: 'laque satinee', resultsRead: 9, competitor: null, leaders: [],
    google: { known: true, holders: [RIVAL], rival: RIVAL, ai: 'cites' },
  }
  const night = async (standing: LeadStanding, overrides: Partial<AuditDeps> = {}) => {
    const read: string[] = []
    const tested: string[] = []
    const { deps, saved } = stub({
      leadsToAudit: async () => [lead(1)],
      standingsOf: async () => new Map([['lead-1', standing]]),
      demandOf: async () => new Map([['laque satinee', { low: 1_000, high: 10_000, readOn: '2026-12-19' }]]),
      pageSpeedKey: async () => 'CLE',
      testOnPhone: async (siteUrl) => {
        tested.push(siteUrl)
        return phone(siteUrl.includes('atelier') ? 72 : 40)
      },
      auditShop: async (siteUrl, product) => {
        read.push(`${product} ${siteUrl}`)
        const theirs = siteUrl.includes('atelier')
        return { site: { ...OBSERVATION, siteUrl, title: theirs ? 'Atelier des Laques' : 'Couleurs', sitemapPages: theirs ? 900 : 27 }, shelf: theirs ? { products: 400, page: true } : { products: 21, page: false } }
      },
      ...overrides,
    })
    const outcome = await buildAudits(deps)
    return { outcome, read, tested, report: saved[0]?.[0]?.report }
  }

  it('lit et teste les deux boutiques par leur accueil, et garde la place lue le matin', async () => {
    const { outcome, read, tested, report } = await night(SEARCHED)
    expect(outcome).toMatchObject({ status: 'done', audited: 1, tested: 1 })
    expect(read).toEqual(['laque satinée https://site-1.fr/', 'laque satinée https://atelier-des-laques.example/'])
    expect(tested).toEqual(['https://site-1.fr/', 'https://atelier-des-laques.example/'])
    expect(report).toMatchObject({
      place: null, rival: null, demand: { low: 1_000, high: 10_000 }, test: { speed: 40 },
      shop: { query: 'laque satinée', rank: null, readOn: '2026-12-19', ai: 'cites', shelf: { products: 21, page: false }, rival: { rank: 2, name: 'Atelier des Laques', page: true, products: 400, pages: 900, test: { speed: 72 } } },
    })
  })

  it('une autre boutique illisible garde sa place et son nom, sans chiffre', async () => {
    const { report } = await night(SEARCHED, { auditShop: async (siteUrl) => (siteUrl.includes('atelier') ? null : { site: { ...OBSERVATION, siteUrl }, shelf: { products: null, page: null } }) })
    expect(report?.shop?.rival).toMatchObject({ rank: 2, name: 'Atelier Des Laques', page: true, products: null, pages: null })
  })

  it('sans boutique comparable, rien a lire ni a tester chez une autre', async () => {
    const { read, tested, report } = await night({ ...SEARCHED, google: { known: false, holders: [], rival: null, ai: 'none' } })
    expect([read.length, tested.length]).toEqual([1, 1])
    expect(report?.shop).toMatchObject({ known: false, rival: null })
  })

  it('illisible cette nuit, elle revient demain ; pas encore cherchee, elle a l audit de tout le monde', async () => {
    expect((await night(SEARCHED, { auditShop: async () => null })).outcome).toMatchObject({ audited: 0, unreadable: 1 })
    const { read, report } = await night({ ...SEARCHED, outcome: 'waiting', query: null, google: null })
    expect(read).toEqual([])
    expect(report).toMatchObject({ shop: null, place: null })
  })

  it('passee en page d attente depuis, elle a l audit d un site en preparation', async () => {
    const { report } = await night(SEARCHED, { auditShop: async (siteUrl) => ({ site: { ...OBSERVATION, siteUrl, state: 'announced', announcement: 'bientôt en ligne' }, shelf: { products: null, page: null } }) })
    expect(report?.launch).toMatchObject({ announced: 'bientôt en ligne' })
  })
})
