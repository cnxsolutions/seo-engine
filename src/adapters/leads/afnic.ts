// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — AFNIC's daily list of the .fr registered the day before
// docs/cadrage-leads.md SRC-4 (P2)
// ─────────────────────────────────────────────────────────────────────────────
//
// AFNIC publishes, for each day, the .fr names registered that day: a UTF-8
// text file, one name per line between `#BOF` and `#EOF`, nothing else — no
// holder, no registrar. Free, and reusable « y compris à des fins
// commerciales », on condition that the data stays intact and the source is
// named (the file's own header): the screen names AFNIC on each of its days.
//
// What the format looked like on 18/12/2026 (20261216_CREA_fr.txt, 4,481 names):
//   # Création : 16/12/2026 / Create : 12/16/2026
//   # TLD : .fr
//   # …licence, French then English…
//   #BOF
//   abc.fr
//   xn--…fr            (an accented name, in punycode)
//   #EOF
// The file of day D appears in the night of D+1 (01:20 that time) and stays 7
// days. A missing day answers 404 with an HTML page: the status and the content
// type are both checked, and the header must name the day asked for.
//
// A failure is LOUD (AfnicUnavailableError): a day silently read as empty
// would be recorded as a day without registrations.

import { normalizeDomain } from '@/src/core/domain/leads/domains'

export const AFNIC_DAILY_BASE = 'https://www.afnic.fr/wp-media/ftp/domaineTLD_Afnic'

const TIMEOUT_MS = 60_000
const RETRY_DELAY_MS = 5_000
/** ~80 KB a day; past 5 MB, it is not the file asked for. */
const MAX_BYTES = 5_000_000

export class AfnicUnavailableError extends Error {
  constructor(message: string, readonly kind: 'absent' | 'network' | 'status' | 'format') {
    super(message)
    this.name = 'AfnicUnavailableError'
  }
}

export interface AfnicDeps {
  fetch: typeof fetch
  sleep: (ms: number) => Promise<void>
}

const defaultDeps: AfnicDeps = {
  fetch,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

export interface DomainList {
  /** Valid .fr names, deduplicated, in the file's order. */
  domains: string[]
  /** Lines that were not a valid .fr name. */
  unreadable: number
}

/** `2026-12-16` → `…/20261216_CREA_fr.txt`. */
export function dailyListUrl(day: string): string {
  return `${AFNIC_DAILY_BASE}/${day.replaceAll('-', '')}_CREA_fr.txt`
}

/** The .fr registered on `day`. */
export async function readRegisteredDomains(day: string, deps: AfnicDeps = defaultDeps): Promise<DomainList> {
  return parseDailyList(await download(dailyListUrl(day), day, deps), day)
}

async function download(url: string, day: string, deps: AfnicDeps): Promise<string> {
  let response: Response
  try {
    response = await deps.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch {
    // One retry: a network hiccup at 11 h should not cost a day.
    await deps.sleep(RETRY_DELAY_MS)
    try {
      response = await deps.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    } catch (error) {
      throw new AfnicUnavailableError(`AFNIC injoignable : ${error instanceof Error ? error.message : String(error)}`, 'network')
    }
  }

  if (response.status === 404) throw new AfnicUnavailableError(`liste du ${day} absente chez l’AFNIC (pas encore publiée, ou plus de 7 jours)`, 'absent')
  if (!response.ok) throw new AfnicUnavailableError(`l’AFNIC a répondu ${response.status}`, 'status')
  if (!/^text\/plain\b/i.test(response.headers.get('content-type') ?? '')) {
    throw new AfnicUnavailableError(`l’AFNIC a répondu autre chose qu’une liste (${response.headers.get('content-type') ?? 'type inconnu'})`, 'format')
  }
  const text = await response.text()
  if (text.length > MAX_BYTES) throw new AfnicUnavailableError('liste de l’AFNIC anormalement longue', 'format')
  return text
}

/** `16/12/2026` in the header line « # Création : 16/12/2026 / Create : 12/16/2026 ». */
const HEADER_DAY = /^#\s*Cr[ée]ation\s*:\s*(\d{2})\/(\d{2})\/(\d{4})/m

export function parseDailyList(text: string, day: string): DomainList {
  const header = HEADER_DAY.exec(text)
  if (!header) throw new AfnicUnavailableError('liste de l’AFNIC sans date de création', 'format')
  const listed = `${header[3]}-${header[2]}-${header[1]}`
  if (listed !== day) throw new AfnicUnavailableError(`liste de l’AFNIC du ${listed}, attendue du ${day}`, 'format')

  const lines = text.split(/\r?\n/)
  const begin = lines.findIndex((line) => line.trim() === '#BOF')
  const end = lines.findIndex((line) => line.trim() === '#EOF')
  // Without #EOF, the download was cut short: a partial day is not a day.
  if (begin < 0 || end < begin) throw new AfnicUnavailableError('liste de l’AFNIC incomplète (#BOF ou #EOF manquant)', 'format')

  const domains = new Set<string>()
  let unreadable = 0
  for (const line of lines.slice(begin + 1, end)) {
    if (line.trim() === '' || line.startsWith('#')) continue
    const domain = normalizeDomain(line)
    if (domain && domain.endsWith('.fr')) domains.add(domain)
    else unreadable += 1
  }
  return { domains: [...domains], unreadable }
}
