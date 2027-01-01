import { describe, expect, it } from 'vitest'
import { buildReport, type SiteObservation } from '@/src/core/domain/leads/audit'
import { ABSENT_PLACE, BEHIND, SHOP_BEHIND, UNLISTED_SHOP } from '@/src/core/domain/leads/audit.fixture'
import { toAuditItem, type AuditRow } from './audit-list'

const NOW = new Date('2026-12-30T21:00:00Z')
const TOKEN = 'a'.repeat(43)
const SITE: SiteObservation = {
  state: 'open', announcement: null,
  siteUrl: 'https://plomberie-fictive.test/', https: true, responseMs: 300, title: 'Plombier à Troyes', titleSaysMore: true, metaDescription: 'Un plombier.',
  wordCount: 500, internalPages: 5, sitemapPages: 5, hasViewport: true, robotsNoindex: false, phoneTappable: true,
}
const REPORT = buildReport(SITE, '2026-12-30')
const COMPARED = buildReport(SITE, '2026-12-30', BEHIND)

const read = (outcome: string, domain = 'plomberie-fictive.test') => ({
  domain, outcome, audience: null as string | null, products: null as string[] | null, google: null as object | null, trade: 'plombier', town: 'Troyes', query: 'plombier Troyes', search_key: 'plombier troyes', rank: null, results_read: 57,
  own: null, competitor: null, leaders: [], read_on: '2026-12-30',
})

const row = (overrides: Partial<AuditRow> = {}, lead: Partial<AuditRow['leads']> = {}): AuditRow => ({
  lead_id: 'lead-1', domain: 'plomberie-fictive.test', token: TOKEN, gaps: 0, report: REPORT, audited_at: '2026-12-30T01:30:00Z', viewed_at: null,
  leads: { contact_until: '2027-01-20', lead_companies: { name: 'PLOMBERIE FICTIVE', city: 'TROYES' }, lead_messages: [], lead_standings: null, ...lead },
  ...overrides,
})
const item = (overrides: Partial<AuditRow> = {}, lead: Partial<AuditRow['leads']> = {}, queue: string[] = ['lead-1']) =>
  toAuditItem(row(overrides, lead), 'https://leads.example.test', queue, NOW)

describe('toAuditItem — où en est un audit, et ce qui manque pour un e-mail (P9h)', () => {
  it('un concurrent prouvé devant : ses écarts, et le lien qui ne compte pas d’ouverture', () => {
    const behind = item({ report: COMPARED, gaps: 3 }, { lead_messages: [{ step: 2, status: 'expired' }, { step: 1, status: 'ready' }] })
    expect(behind).toMatchObject({ state: 'behind', note: null, message: 'ready', speed: 70 })
    expect(behind?.gaps).toHaveLength(3)
    expect(behind?.auditUrl).toBe(`https://leads.example.test/a/${TOKEN}?apercu=1`)
  })

  it('un site en préparation se dit tel, avec ce que l’e-mail propose, même devant un concurrent (P10)', () => {
    const report = buildReport({ ...SITE, state: 'announced', announcement: 'bientôt en ligne' }, '2026-12-30', BEHIND, '43.22A')
    const launch = item({ report, gaps: 3 })
    expect(launch?.state).toBe('launch')
    expect(launch?.note).toContain('Son site annonce «\u00a0bientôt en ligne\u00a0»')
    expect(launch?.gaps.map(({ title }) => title)).toEqual(['Être trouvé dès l’ouverture', 'Un logiciel pour vos devis et vos chantiers'])
  })

  it('comparé sans écart net : aucun e-mail, et la raison', () => {
    const even = item({ report: { ...COMPARED, place: { ...ABSENT_PLACE, outcome: 'ranked', rank: 1 } }, gaps: 0 })
    expect(even).toMatchObject({ state: 'even', gaps: [], message: null })
    expect(even?.note).toContain('rien d’assez net')
  })

  it('sa place lue depuis : comparé la nuit suivante, avec l’heure', () => {
    const tonight = item({}, { lead_standings: read('absent') })
    expect(tonight?.state).toBe('tonight')
    expect(tonight?.note).toContain('cette nuit à 1 h 30')
  })

  it('sa place pas encore lue : la date prévue, celle de la file', () => {
    const awaiting = item()
    expect(awaiting?.state).toBe('awaiting')
    expect(awaiting?.note).toContain('L’outil lira ce qu’il vend')
    // Son site est lu : la date est celle de la file de Google Maps.
    const sorted = item({}, { lead_standings: { ...read('waiting'), audience: 'local' } })
    expect(sorted?.state).toBe('awaiting')
    expect(sorted?.note).toContain('13 h 20')
  })

  it('une place lue pour un autre site de la même entreprise ne compte pas', () => {
    expect(item({}, { lead_standings: read('absent', 'autre.test') })).toMatchObject({ state: 'awaiting', standing: null })
  })

  it('sans clientèle d’une ville, ou la fenêtre passée : pas d’e-mail', () => {
    expect(item({}, { lead_standings: read('online') })?.state).toBe('no_search')
    expect(item({}, { contact_until: '2026-12-29' })?.state).toBe('closed')
    expect(item({}, { contact_until: '2026-12-30' })?.state).toBe('awaiting')
  })

  it('un audit d’avant la comparaison se dit ancien ; un rapport illisible ne s’affiche pas', () => {
    expect(item({ report: { ...REPORT, version: 1 }, gaps: null })?.state).toBe('old')
    expect(item({ report: { version: 9 } })).toBeNull()
  })

  it('un jeton qui n’en est pas un ne donne aucun lien', () => {
    expect(item({ token: '../parametres' })?.auditUrl).toBeNull()
    expect(toAuditItem(row(), null, [], NOW)?.auditUrl).toBeNull()
  })
})

describe('une boutique en ligne (P9f)', () => {
  const PAGE = { known: false, holders: [{ rank: 1, host: 'couleurs.test', url: 'https://couleurs.test/', kind: 'specialist' }], rival: null, ai: 'none' }
  const shop = (outcome: string, more: object = {}) => ({ lead_standings: { ...read(outcome), audience: 'shop', trade: null, town: null, products: ['laque satinée'], ...more } })

  it('sa place sur Google ; l audit se refait la nuit suivante avec l autre boutique', () => {
    const unlisted = item({}, shop('unlisted', { google: PAGE }))
    expect(unlisted).toMatchObject({ state: 'shop_unlisted', gaps: [], standing: { google: PAGE } })
    expect(unlisted?.note).toContain('L’audit se refait avec la boutique qui passe devant')
    expect(item({}, { ...shop('unlisted', { google: PAGE }), contact_until: '2026-12-29' })?.note).toContain('fenêtre de contact est passée')
    expect(item({}, shop('listed', { rank: 4, google: PAGE }))?.state).toBe('shop_listed')
    expect(item({}, shop('preorder'))).toMatchObject({ state: 'shop_off', note: expect.stringContaining('pas d’e-mail') })
  })

  it('audit refait : ce que l e-mail peut dire, ou pourquoi il n y en a pas', () => {
    const behind = item({ report: buildReport(SITE, '2026-12-30', SHOP_BEHIND), gaps: 3 }, shop('unlisted', { google: PAGE }))
    expect(behind).toMatchObject({ state: 'shop_unlisted', note: null })
    expect(behind?.gaps.map(({ title }) => title)).toEqual(['On le voit avant vous.', 'Il a une page pour ce produit.', expect.stringContaining('fiches de produits en ligne, vous 21.'), 'Son site s’affiche plus vite : 5,3 s contre 6,5 s.', 'Google le cite dans sa réponse.'])
    const alone = buildReport(SITE, '2026-12-30', { ...SHOP_BEHIND, shop: { ...UNLISTED_SHOP, rival: null } })
    expect(item({ report: alone, gaps: 0 }, shop('unlisted', { google: PAGE }))).toMatchObject({ gaps: [], note: expect.stringContaining('rien d’assez net') })
    const unknown = buildReport(SITE, '2026-12-30', { ...SHOP_BEHIND, shop: { ...UNLISTED_SHOP, known: false, rival: null } })
    expect(item({ report: unknown, gaps: 1 }, shop('unlisted', { google: PAGE }))?.gaps).toEqual([expect.objectContaining({ title: 'Google ne montre aucune page de sa boutique.' })])
  })

  it('pas encore cherchee : le matin suivant, tant que sa fenetre est ouverte', () => {
    expect(item({}, shop('waiting'))).toMatchObject({ state: 'shop_waiting', note: expect.stringContaining('sera cherchée') })
    expect(item({}, { ...shop('waiting'), contact_until: '2026-12-29' })?.state).toBe('closed')
  })

  it('un site en preparation garde son propre audit (B8), un ancien audit montre sa place', () => {
    const report = buildReport({ ...SITE, state: 'announced', announcement: 'bientôt en ligne' }, '2026-12-30', BEHIND, '47.91B')
    expect(item({ report }, shop('waiting'))?.state).toBe('launch')
    expect(item({ report: { ...REPORT, version: 1 }, gaps: null }, shop('unlisted', { google: PAGE }))?.state).toBe('shop_unlisted')
  })

  it('une adresse qui n est pas http(s) ne s affiche pas (R13)', () => {
    const forged = { ...PAGE, holders: [{ ...PAGE.holders[0], url: 'javascript:alert(1)' }] }
    expect(item({}, shop('unlisted', { google: forged }))?.standing).toBeNull()
  })
})
