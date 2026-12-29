import { describe, expect, it } from 'vitest'
import {
  contactWindow,
  DEFAULT_PRIORITY_ACTIVITIES,
  isPriorityActivity,
  leadScore,
  matchOf,
  parseActivityList,
  qualify,
  type CompanyToQualify,
  type DomainReading,
} from './qualification'

const SIREN = '912345675'
const OTHER = '732829320'
const company: CompanyToQualify = { siren: SIREN, activity: '43.22A', createdOn: '2026-12-10', reviewedOn: null, establishedOn: null }

function reading(domain: string, overrides: Partial<DomainReading> = {}): DomainReading {
  return {
    domain,
    dns: 'web',
    registeredOn: null,
    readAt: '2026-12-12T01:30:00Z',
    siteClass: 'faible',
    siteUrl: `https://${domain}/`,
    sirensFound: [],
    email: null,
    emailPage: null,
    nameSeen: false,
    addressSeen: false,
    ...overrides,
  }
}

const options = { priorityActivities: DEFAULT_PRIORITY_ACTIVITIES, clientHosts: new Set<string>() }

describe('matchOf — a qui est ce domaine (R5)', () => {
  it('le SIREN de l entreprise sur le site est une preuve', () => {
    expect(matchOf(SIREN, '2026-12-10', reading('a.fr', { sirensFound: [OTHER, SIREN] }))).toBe('siren')
  })

  it('le SIREN d une autre entreprise : ce site n est pas le sien, meme avec son nom', () => {
    expect(matchOf(SIREN, '2026-12-10', reading('a.fr', { sirensFound: [OTHER], nameSeen: true, addressSeen: true }))).toBeNull()
  })

  it('le nom et l adresse du siege, ou un depot AFNIC a moins d un mois de la creation, sont des indices', () => {
    expect(matchOf(SIREN, '2026-12-10', reading('a.fr', { nameSeen: true, addressSeen: true }))).toBe('indice')
    expect(matchOf(SIREN, '2026-12-10', reading('a.fr', { registeredOn: '2026-11-15' }))).toBe('indice')
    expect(matchOf(SIREN, '2026-12-10', reading('a.fr', { registeredOn: '2027-01-09' }))).toBe('indice')
  })

  it('le nom sans l adresse du siege : le site d un homonyme ou d une marque, pas le sien', () => {
    expect(matchOf(SIREN, '2026-12-10', reading('a.fr', { nameSeen: true }))).toBeNull()
    expect(matchOf(SIREN, '2026-12-10', reading('a.fr', { nameSeen: true, addressSeen: null }))).toBeNull()
    expect(matchOf(SIREN, '2026-12-10', reading('a.fr', { addressSeen: true }))).toBeNull()
  })

  it('rien de tout cela : pas le sien', () => {
    expect(matchOf(SIREN, '2026-12-10', reading('a.fr'))).toBeNull()
    expect(matchOf(SIREN, '2026-12-10', reading('a.fr', { registeredOn: '2026-10-01' }))).toBeNull()
  })
})

describe('qualify — un prospect par entreprise', () => {
  it('prefere la preuve a l indice, puis le domaine avec une adresse, puis le .fr', () => {
    const result = qualify(
      company,
      [
        reading('indice.fr', { nameSeen: true, addressSeen: true, email: 'contact@indice.fr', emailPage: 'https://indice.fr/contact' }),
        reading('preuve.com', { sirensFound: [SIREN] }),
        reading('preuve.fr', { sirensFound: [SIREN], email: 'contact@preuve.fr', emailPage: 'https://preuve.fr/mentions-legales' }),
      ],
      options,
    )
    expect(result).toMatchObject({
      status: 'prospect',
      prospect: { domain: 'preuve.fr', match: 'siren', email: 'contact@preuve.fr', emailPage: 'https://preuve.fr/mentions-legales' },
    })
  })

  it('sans domaine a elle : un prospect sans site, sans adresse', () => {
    const result = qualify(company, [reading('autre.fr', { sirensFound: [OTHER], email: 'x@autre.fr' }), reading('rien.fr')], options)
    expect(result).toMatchObject({ status: 'prospect', prospect: { domain: null, match: null, siteClass: 'aucun', email: null } })
  })

  it('le site d une marque du meme nom ne devient pas le sien, et son adresse n est pas retenue', () => {
    const result = qualify(company, [reading('marque.com', { siteClass: 'correct', nameSeen: true, email: 'contact@marque.com', emailPage: 'https://marque.com/' })], options)
    expect(result).toMatchObject({ prospect: { domain: null, match: null, email: null, emailPage: null } })
  })

  it('un domaine sans adresse web : le domaine est le sien, le site n existe pas', () => {
    const result = qualify(company, [reading('depose.fr', { dns: 'mail', siteClass: null, readAt: null, registeredOn: '2026-12-09' })], options)
    expect(result).toMatchObject({ prospect: { domain: 'depose.fr', match: 'indice', siteClass: 'aucun' } })
  })

  it('un site ferme aux robots garde une classe inconnue', () => {
    const result = qualify(company, [reading('ferme.fr', { siteClass: null, registeredOn: '2026-12-09' })], options)
    expect(result).toMatchObject({ prospect: { domain: 'ferme.fr', siteClass: null } })
  })

  it('une entreprise dont le domaine est celui d un client est un client (R1)', () => {
    const result = qualify(company, [reading('client.fr', { sirensFound: [SIREN] })], { ...options, clientHosts: new Set(['client.fr']) })
    expect(result).toEqual({ status: 'client', domain: 'client.fr' })
  })

  it('un domaine de client qui n est pas le sien ne la rend pas cliente', () => {
    const result = qualify(company, [reading('client.fr', { sirensFound: [OTHER] })], { ...options, clientHosts: new Set(['client.fr']) })
    expect(result.status).toBe('prospect')
  })
})

describe('score (QUAL-4, R2b)', () => {
  it('besoin fois priorite de l activite', () => {
    expect(leadScore('aucun', true)).toBe(100)
    expect(leadScore('construction', true)).toBe(90)
    expect(leadScore('faible', true)).toBe(70)
    expect(leadScore('correct', true)).toBe(30)
    expect(leadScore('faible', false)).toBe(42)
    expect(leadScore(null, true)).toBe(50)
  })

  it('le BTP, les architectes et les paysagistes passent en tete', () => {
    for (const activity of ['41.20A', '42.11Z', '43.22A', '71.11Z', '81.30Z']) {
      expect(isPriorityActivity(activity, DEFAULT_PRIORITY_ACTIVITIES)).toBe(true)
    }
    for (const activity of ['71.12B', '81.29A', '56.10A', null]) {
      expect(isPriorityActivity(activity, DEFAULT_PRIORITY_ACTIVITIES)).toBe(false)
    }
  })

  it('lit la liste des parametres et signale ce qui n est pas un code', () => {
    expect(parseActivityList(' 43, 71.11z ;81.30Z\n43 4 beton')).toEqual({ codes: ['43', '71.11Z', '81.30Z'], invalid: ['4', 'BETON'] })
  })
})

describe('fenetre de contact (R6)', () => {
  it('de J+3 a J+30 apres la creation, ou apres le depot du domaine s il est posterieur', () => {
    expect(contactWindow('2026-12-10', null)).toEqual({ from: '2026-12-13', until: '2027-01-09' })
    expect(contactWindow('2026-12-10', '2026-12-20')).toEqual({ from: '2026-12-23', until: '2027-01-19' })
    expect(contactWindow('2026-12-10', '2026-11-30')).toEqual({ from: '2026-12-13', until: '2027-01-09' })
  })

  it('part du jour le plus tardif : creation, depot du domaine, revue', () => {
    expect(contactWindow('2026-12-10', '2026-12-20', '2027-01-09')).toEqual({ from: '2027-01-12', until: '2027-02-08' })
    expect(contactWindow('2026-12-10', null, null)).toEqual({ from: '2026-12-13', until: '2027-01-09' })
  })

  it('un site que la revue a trouve ouvre sa fenetre a la revue (QUAL-5)', () => {
    const reviewed = { ...company, reviewedOn: '2027-01-09' }
    const found = qualify(reviewed, [reading('dulac.fr', { sirensFound: [SIREN], email: 'contact@dulac.fr', emailPage: 'https://dulac.fr/contact' })], options)
    expect(found).toMatchObject({ status: 'prospect', prospect: { domain: 'dulac.fr', contactFrom: '2027-01-12', contactUntil: '2027-02-08' } })
  })

  it('un cabinet deja installe se contacte des sa collecte, six mois durant (P9e)', () => {
    const firm = { ...company, activity: '69.20Z', createdOn: '2004-03-01', establishedOn: '2026-12-30' }
    const found = qualify(firm, [reading('cabinet.fr', { sirensFound: [SIREN], registeredOn: '2026-12-20' })], options)
    expect(found).toMatchObject({ prospect: { domain: 'cabinet.fr', contactFrom: '2026-12-30', contactUntil: '2027-06-28' } })
  })

  it('une revue qui ne trouve toujours aucun site ne rouvre pas la fenetre', () => {
    const reviewed = { ...company, reviewedOn: '2027-01-09' }
    for (const readings of [[], [reading('dulac.fr', { sirensFound: [SIREN], siteClass: 'construction' })], [reading('dulac.fr', { sirensFound: [SIREN], siteClass: null })]]) {
      expect(qualify(reviewed, readings, options)).toMatchObject({ prospect: { contactFrom: '2026-12-13', contactUntil: '2027-01-09' } })
    }
  })
})
