// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what the DNS says about a domain
// docs/cadrage-leads.md SRC-4, SRC-5 (P2)
// ─────────────────────────────────────────────────────────────────────────────
//
// Three questions at most, stopping at the first answer that settles it:
// an address (A, then AAAA) means something answers on the web; otherwise a
// mail server (MX) means a domain kept for e-mail; otherwise the domain exists
// and holds nothing. NXDOMAIN on the first question: no such domain.
//
// Only the DNS: nothing here opens a connection to the domain itself. Reading
// a site is P3's, behind the network guard (R12).
//
// Volume: ~4,500 AFNIC names and ~6,000 candidates a day, through the server's
// own resolver, a few at a time.

import { Resolver } from 'node:dns/promises'
import type { DnsResult } from '@/src/core/domain/leads/domains'

/** The three lookups used, as `node:dns/promises` gives them. */
export interface DnsLookup {
  resolve4(domain: string): Promise<unknown[]>
  resolve6(domain: string): Promise<unknown[]>
  resolveMx(domain: string): Promise<Array<{ exchange: string }>>
}

/** Concurrent lookups: enough to read a day in a minute or two, few enough not to flood the resolver. */
export const DNS_CONCURRENCY = 16

function defaultLookup(): DnsLookup {
  // Two tries of 3 s: a slow name server is a bad answer, not a reason to wait.
  return new Resolver({ timeout: 3_000, tries: 2 })
}

type Answer = 'found' | 'nodata' | 'absent' | 'failed'

async function ask(question: () => Promise<unknown[]>): Promise<Answer> {
  try {
    return (await question()).length > 0 ? 'found' : 'nodata'
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code
    if (code === 'ENOTFOUND') return 'absent'
    if (code === 'ENODATA') return 'nodata'
    // ETIMEOUT, ESERVFAIL (a broken delegation), EREFUSED…
    return 'failed'
  }
}

export async function checkDomain(domain: string, lookup: DnsLookup): Promise<DnsResult> {
  const address = await ask(() => lookup.resolve4(domain))
  if (address === 'found') return 'web'
  if (address === 'absent') return 'absent'
  if (address === 'failed') return 'unknown'

  const address6 = await ask(() => lookup.resolve6(domain))
  if (address6 === 'found') return 'web'
  if (address6 === 'failed') return 'unknown'

  // A « null MX » (RFC 7505: one record, exchange `.`) says the domain takes no mail.
  const mail = await ask(async () => (await lookup.resolveMx(domain)).filter((record) => record.exchange !== '' && record.exchange !== '.'))
  if (mail === 'found') return 'mail'
  if (mail === 'failed') return 'unknown'
  return 'empty'
}

/** Every domain's answer, `concurrency` lookups at a time. */
export async function checkDomains(
  domains: readonly string[],
  { lookup = defaultLookup(), concurrency = DNS_CONCURRENCY }: { lookup?: DnsLookup; concurrency?: number } = {},
): Promise<Map<string, DnsResult>> {
  const results = new Map<string, DnsResult>()
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < domains.length) {
      const domain = domains[next++]
      results.set(domain, await checkDomain(domain, lookup))
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, domains.length) }, worker))
  return results
}
