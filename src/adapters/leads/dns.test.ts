import { describe, expect, it } from 'vitest'
import { checkDomain, checkDomains, type DnsLookup } from './dns'

type Records = { a?: string[]; aaaa?: string[]; mx?: string[] }

function dnsError(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`query ${code}`), { code })
}

/** A fake DNS: a zone per domain, `undefined` for NXDOMAIN, an error code for a failing server. */
function lookupOf(zones: Record<string, Records | string | undefined>): DnsLookup & { asked: string[] } {
  const asked: string[] = []
  const answer = async (domain: string, type: keyof Records) => {
    asked.push(`${type} ${domain}`)
    const zone = zones[domain]
    if (zone === undefined) throw dnsError('ENOTFOUND')
    if (typeof zone === 'string') throw dnsError(zone)
    const records = zone[type]
    if (!records) throw dnsError('ENODATA')
    return records
  }
  return {
    asked,
    resolve4: (domain) => answer(domain, 'a'),
    resolve6: (domain) => answer(domain, 'aaaa'),
    resolveMx: async (domain) => (await answer(domain, 'mx')).map((exchange) => ({ exchange, priority: 10 })),
  }
}

describe('checkDomain', () => {
  it('une adresse IPv4 suffit : une seule question', async () => {
    const lookup = lookupOf({ 'site.fr': { a: ['192.0.2.1'] } })
    expect(await checkDomain('site.fr', lookup)).toBe('web')
    expect(lookup.asked).toEqual(['a site.fr'])
  })

  it('une adresse IPv6 seule vaut un site', async () => {
    expect(await checkDomain('v6.fr', lookupOf({ 'v6.fr': { aaaa: ['2001:db8::1'] } }))).toBe('web')
  })

  it('sans adresse, un serveur de messagerie : un domaine pour l e-mail', async () => {
    expect(await checkDomain('mail.fr', lookupOf({ 'mail.fr': { mx: ['mx.exemple.net'] } }))).toBe('mail')
  })

  it('un « null MX » ne vaut pas une messagerie', async () => {
    expect(await checkDomain('rien.fr', lookupOf({ 'rien.fr': { mx: ['.'] } }))).toBe('empty')
    expect(await checkDomain('vide.fr', lookupOf({ 'vide.fr': {} }))).toBe('empty')
  })

  it('NXDOMAIN : le domaine n existe pas, sans autre question', async () => {
    const lookup = lookupOf({})
    expect(await checkDomain('absent.fr', lookup)).toBe('absent')
    expect(lookup.asked).toEqual(['a absent.fr'])
  })

  it('un serveur qui ne repond pas ou une delegation cassee : inconnu, jamais « absent »', async () => {
    for (const code of ['ETIMEOUT', 'ESERVFAIL', 'EREFUSED']) {
      expect(await checkDomain('casse.fr', lookupOf({ 'casse.fr': code })), code).toBe('unknown')
    }
  })
})

describe('checkDomains', () => {
  it('rend la reponse de chaque domaine, quelques questions a la fois', async () => {
    let inFlight = 0
    let peak = 0
    const slow: DnsLookup = {
      resolve4: async (domain) => {
        inFlight++
        peak = Math.max(peak, inFlight)
        await new Promise((resolve) => setTimeout(resolve, 2))
        inFlight--
        if (domain.startsWith('absent')) throw dnsError('ENOTFOUND')
        return ['192.0.2.1']
      },
      resolve6: async () => [],
      resolveMx: async () => [],
    }
    const domains = Array.from({ length: 20 }, (_, i) => (i % 2 ? `absent${i}.fr` : `site${i}.fr`))
    const results = await checkDomains(domains, { lookup: slow, concurrency: 4 })
    expect(results.size).toBe(20)
    expect(results.get('site0.fr')).toBe('web')
    expect(results.get('absent1.fr')).toBe('absent')
    expect(peak).toBe(4)
  })

  it('une liste vide ne pose aucune question', async () => {
    expect((await checkDomains([], { lookup: lookupOf({}) })).size).toBe(0)
  })
})
