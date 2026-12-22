import { describe, expect, it } from 'vitest'
import type { SiteObservation } from '@/src/core/domain/leads/audit'
import { AUDIT_SAVE_BATCH, buildAudits, type AuditDeps, type LeadToAudit, type NewAudit } from './audits'

// The run of the 20/12 at 1 h 30 in Paris.
const NOW = new Date('2026-12-20T00:30:00Z')

const OBSERVATION: SiteObservation = {
  siteUrl: 'https://plomberie-du-lac.fr/',
  https: true,
  responseMs: 500,
  title: 'Plombier à Troyes — Plomberie du Lac',
  metaDescription: '',
  h1: 'Plombier à Troyes',
  wordCount: 420,
  internalPages: 6,
  sitemapPages: null,
  hasViewport: true,
  robotsNoindex: false,
  hasLocalBusiness: false,
  cityOnHome: true,
}

const lead = (n: number, siteUrl = `https://site-${n}.fr/`): LeadToAudit => ({
  leadId: `lead-${n}`,
  domain: `site-${n}.fr`,
  siteUrl,
  name: `ENTREPRISE ${n}`,
  city: 'TROYES',
  activity: '43.22A',
})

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
    auditSite: async (siteUrl) => (siteUrl === 'https://ferme.fr/' ? null : { ...OBSERVATION, siteUrl }),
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

describe('buildAudits — les audits de la nuit (AUD-1, AUD-2)', () => {
  it('fige le rapport de chaque site lu, avec ses trois sujets et deux jetons distincts', async () => {
    const { deps, saved, asked } = stub()
    expect(await buildAudits(deps)).toEqual({ status: 'done', audited: 1, unreadable: 1 })
    expect(asked).toEqual([{ today: '2026-12-20', limit: expect.any(Number) }])
    expect(saved).toHaveLength(1)
    const [audit] = saved[0]
    expect(audit).toMatchObject({ leadId: 'lead-1', domain: 'site-1.fr', token: 'jeton-1', unsubscribeToken: 'jeton-2' })
    expect(audit.report).toMatchObject({ version: 1, siteUrl: 'https://site-1.fr/', readOn: '2026-12-20' })
    expect(audit.report.subjects[0]).toBe('Plombier à Troyes : dépannage rapide et devis gratuit')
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
    expect(await buildAudits(deps)).toEqual({ status: 'done', audited: AUDIT_SAVE_BATCH + 2, unreadable: 1 })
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
