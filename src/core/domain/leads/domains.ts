// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — domain names: which are valid, which a company may own
// docs/cadrage-leads.md SRC-4, SRC-5 (P2)
// ─────────────────────────────────────────────────────────────────────────────
//
// Two sources of domains feed P3, which will read the sites:
//   - the .fr registered the day before (AFNIC's daily list, SRC-4);
//   - the names a newly created company would likely have registered, built
//     from its own name and town (SRC-5), then checked in the DNS.
//
// A candidate is a guess, never a proof: « PLOMBERIE DU LAC » may well not
// own plomberie-du-lac.fr. P3 decides, by reading the site's legal notice
// (R5: the SIREN found there is the proof).
//
// Pure: no network, no database.

/** What the DNS says about a domain. */
export type DnsResult =
  /** An address (A or AAAA): something answers on the web — a site, a parking or construction page (P3 tells). */
  | 'web'
  /** No address, but a mail server (MX): a domain kept for e-mail. */
  | 'mail'
  /** The domain exists, with neither address nor mail server. */
  | 'empty'
  /** No such domain (NXDOMAIN). */
  | 'absent'
  /** No usable answer: timeout, broken delegation. */
  | 'unknown'

export const DNS_RESULTS: readonly DnsResult[] = ['web', 'mail', 'empty', 'absent', 'unknown']

/** A candidate worth keeping: the domain exists. */
export function isFound(result: DnsResult): boolean {
  return result === 'web' || result === 'mail' || result === 'empty'
}

/** Why a line of the AFNIC list was not recorded. */
export type DomainListExclusion = 'nom_illisible'

export const DOMAIN_LIST_EXCLUSIONS: readonly DomainListExclusion[] = ['nom_illisible']

/**
 * An AFNIC domain that no company has claimed is deleted after this many days
 * (collecte minimale, docs/leads-rgpd.md): long enough for the contact window
 * (R6, J+30) of a company created before or after the registration.
 */
export const LISTED_DOMAIN_RETENTION_DAYS = 60

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const TOP_LEVEL = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/
const MAX_DOMAIN_LENGTH = 253

/**
 * A domain in its stored form — lower case, ASCII (an accented name is in its
 * punycode form, `xn--…`), without the final dot — or null when it is not a
 * valid one.
 */
export function normalizeDomain(raw: string): string | null {
  const domain = raw.trim().toLowerCase().replace(/\.$/, '')
  if (domain.length === 0 || domain.length > MAX_DOMAIN_LENGTH) return null
  const labels = domain.split('.')
  if (labels.length < 2) return null
  if (!labels.every((label) => LABEL.test(label))) return null
  return TOP_LEVEL.test(labels[labels.length - 1]) ? domain : null
}

/** Legal forms, dropped from a name: nobody registers « sarl-dupont.fr » for « DUPONT SARL ». */
const LEGAL_FORMS = new Set([
  'sa', 'sas', 'sasu', 'sarl', 'sarlu', 'eurl', 'snc', 'sca', 'sci', 'scp', 'scm', 'scop', 'scea',
  'sel', 'selarl', 'selas', 'selafa', 'selca', 'earl', 'gaec', 'gie', 'ei', 'eirl',
])

/** A town's arrondissement or postal suffix: « PARIS 11 », « LYON 3E », « MARSEILLE CEDEX ». */
const TOWN_NOISE = /^(?:\d+(?:e|er|eme)?|arrondissement|cedex)$/

/** Below this, a name is too short to point at anyone (« ab.fr »). */
const MIN_NAME_LENGTH = 3

function words(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/&/g, ' et ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
}

/** The words of a company's name that name it: accents folded, legal form dropped. */
export function companyNameWords(name: string): string[] {
  return words(name).filter((word) => !LEGAL_FORMS.has(word))
}

/** The words of a town, without its arrondissement or postal suffix. */
export function townNameWords(town: string | null): string[] {
  return words(town ?? '').filter((word) => !TOWN_NOISE.test(word))
}

/**
 * Whether a page names the company: its name, then its town when it has one,
 * each as whole words. A hint, never a proof (R5): two companies may share both.
 */
export function nameAppearsIn(text: string, name: string, town: string | null): boolean {
  const nameWords = companyNameWords(name)
  if (nameWords.join('').length < MIN_NAME_LENGTH) return false
  const haystack = ` ${words(text).join(' ')} `
  if (!haystack.includes(` ${nameWords.join(' ')} `)) return false
  const townWords = townNameWords(town)
  return townWords.length === 0 || haystack.includes(` ${townWords.join(' ')} `)
}

/** How roads and their names are shortened, on a site or in Sirene. */
const ADDRESS_WORDS: Readonly<Record<string, string>> = {
  r: 'rue', av: 'avenue', ave: 'avenue', bd: 'boulevard', bld: 'boulevard', blvd: 'boulevard', boul: 'boulevard',
  imp: 'impasse', ch: 'chemin', che: 'chemin', chem: 'chemin', rte: 'route', pl: 'place', all: 'allee', sq: 'square',
  crs: 'cours', fg: 'faubourg', fbg: 'faubourg', res: 'residence', lot: 'lotissement', za: 'zone artisanale', zi: 'zone industrielle',
  st: 'saint', ste: 'sainte', dr: 'docteur', gal: 'general', mal: 'marechal', pdt: 'president', ier: '1er', premier: '1er',
}

/** Words an address is written with or without: « rue de la Paix », « lieu-dit Le Bourg ». */
const ADDRESS_FILLERS = new Set(['de', 'du', 'des', 'd', 'la', 'le', 'les', 'l', 'lieu', 'dit', 'lieudit'])

/** « 12 B » in Sirene, « 12bis » or « 12 bis » on a site. */
const NUMBER_SUFFIXES: Readonly<Record<string, string>> = { b: 'bis', t: 'ter', q: 'quater' }

/** Between a street and its postal code: a building, a floor, a zone. */
const ADDRESS_GAP_WORDS = 10

function addressWords(text: string): string[] {
  const spelled = words(text)
    .flatMap((word) => {
      const glued = /^(\d+)(b|bis|t|ter|q|quater|[a-z])$/.exec(word)
      return glued ? [glued[1], glued[2]] : [word]
    })
    .map((word, index, all) => (/^\d+$/.test(all[index - 1] ?? '') ? (NUMBER_SUFFIXES[word] ?? word) : word))
  return spelled.flatMap((word) => (ADDRESS_WORDS[word] ?? word).split(' ')).filter((word) => !ADDRESS_FILLERS.has(word))
}

/**
 * Whether a page shows this very address: the whole street, number included,
 * soon followed by its postal code or its town. Spelling varies (« 12 av.
 * Pasteur » for « 12 AVENUE PASTEUR »); another number is another address.
 */
export function addressAppearsIn(text: string, address: { street: string | null; postalCode: string | null; city: string | null }): boolean {
  const street = addressWords(address.street ?? '')
  if (street.join('').length < MIN_NAME_LENGTH) return false
  const town = addressWords(townNameWords(address.city).join(' '))
  const places = [addressWords(address.postalCode ?? ''), town].filter((place) => place.length > 0).map((place) => ` ${place.join(' ')} `)
  const page = addressWords(text)
  for (let start = page.indexOf(street[0]); start !== -1; start = page.indexOf(street[0], start + 1)) {
    if (!street.every((word, index) => page[start + index] === word)) continue
    const end = start + street.length
    const following = page.slice(end, end + ADDRESS_GAP_WORDS)
    // Past the first postal code and its town, it is another address.
    const code = following.findIndex((word) => /^\d{5}$/.test(word))
    const after = ` ${(code === -1 ? following : following.slice(0, code + 1 + town.length)).join(' ')} `
    if (places.some((place) => after.includes(place))) return true
  }
  return false
}

/**
 * The domains a company named `name`, based in `town`, would likely own, most
 * likely first: `nom.fr`, `nom-en-mots.fr`, the same in .com, then with the
 * town. Six at most: each one costs a DNS query, for ~1,150 companies a day.
 */
export function candidateDomains(name: string, town: string | null): string[] {
  const nameWords = companyNameWords(name)
  const joined = nameWords.join('')
  if (joined.length < MIN_NAME_LENGTH) return []
  const hyphenated = nameWords.join('-')

  const stems = [`${joined}.fr`, `${hyphenated}.fr`, `${joined}.com`, `${hyphenated}.com`]

  const townWords = townNameWords(town)
  // « BOULANGERIE DE TROYES » in Troyes: the town is already in the name.
  if (townWords.length > 0 && !hyphenated.includes(townWords.join('-'))) {
    stems.push(`${joined}-${townWords.join('')}.fr`, `${hyphenated}-${townWords.join('-')}.fr`)
  }

  const candidates: string[] = []
  for (const stem of stems) {
    const domain = normalizeDomain(stem)
    if (domain && !candidates.includes(domain)) candidates.push(domain)
  }
  return candidates
}
