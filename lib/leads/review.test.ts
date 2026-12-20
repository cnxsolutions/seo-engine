import { describe, expect, it } from 'vitest'
import type { DnsResult } from '@/src/core/domain/leads/domains'
import type { CheckedDomain, CompanyName } from './domains'
import { REVIEW_BATCH, reviewCompanies, REVIEWS_PER_RUN, type ReviewDeps } from './review'

// The run of the 19/12 at 11:00 in Paris.
const NOW = new Date('2026-12-19T10:00:00Z')

interface Stub extends ReviewDeps {
  asked: Array<{ today: string; after: string | null; limit: number }>
  saved: Array<CheckedDomain & { siren: string }>
  marked: Array<{ sirens: string[]; today: string }>
}

/** `plomberiedulac.*` has an address, `panne…` gives no answer, the rest does not exist. */
function dnsOf(domain: string): DnsResult {
  if (domain.startsWith('plomberiedulac.')) return 'web'
  if (domain.startsWith('panne')) return 'unknown'
  return 'absent'
}

const company = (siren: string, name: string, city: string | null = 'TROYES'): CompanyName => ({ siren, name, city })

function stub(overrides: Partial<ReviewDeps> = {}): Stub {
  const stubbed: Stub = {
    asked: [],
    saved: [],
    marked: [],
    settings: async () => ({ enabled: true, sireneKey: 'cle-sirene' }),
    companiesDueForReview: async (today, after, limit) => {
      stubbed.asked.push({ today, after, limit })
      return []
    },
    checkDomains: async (domains) => new Map(domains.map((domain) => [domain, dnsOf(domain)])),
    saveCandidateDomains: async (domains) => {
      stubbed.saved.push(...domains)
    },
    markCompaniesReviewed: async (sirens, today) => {
      stubbed.marked.push({ sirens: [...sirens], today })
      return 1
    },
    now: () => NOW,
    ...overrides,
  }
  return stubbed
}

describe('reviewCompanies — l interrupteur', () => {
  it('ne revoit rien, collecte coupee ou sans cle', async () => {
    for (const settings of [{ enabled: false, sireneKey: 'cle' }, { enabled: true, sireneKey: null }]) {
      const s = stub({ settings: async () => settings })
      expect((await reviewCompanies(s)).status).toBe('off')
      expect(s.asked).toEqual([])
    }
  })
})

describe('reviewCompanies — la revue a J+30 et J+60 (QUAL-5)', () => {
  it('cherche de nouveau les domaines des entreprises dues, les enregistre, puis date leur revue', async () => {
    const s = stub({
      companiesDueForReview: async (today, after, limit) => {
        s.asked.push({ today, after, limit })
        return after === null ? [company('912345675', 'PLOMBERIE DU LAC'), company('912345683', 'PANNE TOTALE', null)] : []
      },
    })
    const outcome = await reviewCompanies(s)

    expect(s.asked).toEqual([{ today: '2026-12-19', after: null, limit: REVIEW_BATCH }])
    expect(s.saved).toEqual([
      { domain: 'plomberiedulac.fr', siren: '912345675', dns: 'web' },
      { domain: 'plomberiedulac.com', siren: '912345675', dns: 'web' },
    ])
    // Revue datee pour les deux : celle dont le DNS n'a pas repondu aussi, la prochaine la reprendra.
    expect(s.marked).toEqual([{ sirens: ['912345675', '912345683'], today: '2026-12-19' }])
    expect(outcome).toEqual({ status: 'done', reviewed: 2, found: 2, withSite: 2, unknown: 4, reopened: 1 })
  })

  it('avance par SIREN, lot apres lot, et s arrete au premier lot incomplet', async () => {
    const full = Array.from({ length: REVIEW_BATCH }, (_, i) => company(String(100_000_000 + i), `ENTREPRISE ${i}`))
    const s = stub({
      companiesDueForReview: async (today, after, limit) => {
        s.asked.push({ today, after, limit })
        return after === null ? full : [company('999999999', 'DERNIERE')]
      },
    })
    expect(await reviewCompanies(s)).toMatchObject({ status: 'done', reviewed: REVIEW_BATCH + 1 })
    expect(s.asked.map((entry) => entry.after)).toEqual([null, full[full.length - 1].siren])
  })

  it('ne revoit pas plus que le plafond d un passage', async () => {
    const s = stub({
      companiesDueForReview: async (today, after, limit) => {
        s.asked.push({ today, after, limit })
        const start = s.asked.length * REVIEW_BATCH
        return Array.from({ length: REVIEW_BATCH }, (_, i) => company(String(100_000_000 + start + i), `ENTREPRISE ${start + i}`))
      },
    })
    expect(await reviewCompanies(s)).toMatchObject({ status: 'done', reviewed: REVIEWS_PER_RUN })
    expect(s.asked).toHaveLength(REVIEWS_PER_RUN / REVIEW_BATCH)
  })

  it('des domaines non enregistres ne datent aucune revue : le lot revient le lendemain', async () => {
    const s = stub({
      companiesDueForReview: async (_today, after) => (after === null ? [company('912345675', 'PLOMBERIE DU LAC')] : []),
      saveCandidateDomains: async () => {
        throw new Error('domaines non enregistrés : connexion perdue')
      },
    })
    expect(await reviewCompanies(s)).toEqual({ status: 'failed', reviewed: 0, message: 'domaines non enregistrés : connexion perdue' })
    expect(s.marked).toEqual([])
  })
})
