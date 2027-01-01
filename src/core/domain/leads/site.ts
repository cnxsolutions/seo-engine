// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what a prospect's site says
// docs/cadrage-leads.md QUAL-1, QUAL-2, QUAL-3, R4, R5 (P3)
// ─────────────────────────────────────────────────────────────────────────────
//
// Pure reading of pages already downloaded (by the guarded reader, R12):
//   - the SIRENs the site declares — the proof of R5. A number counts only next
//     to the word that announces it (SIREN, SIRET, RCS, TVA…) and with a valid
//     checksum: a phone number or an order number is not a company;
//   - the e-mail addresses published ON THE SITE'S OWN DOMAIN (R4): never an
//     address guessed, never one at a webmail;
//   - the links to the pages that carry them (legal notice, contact);
//   - the class of the site (QUAL-2): none, parked, under construction, weak,
//     correct.
//
// Everything read here comes from a stranger's page: it is data, matched and
// counted, never trusted (R13 escapes it wherever it is shown).

import { decodeHtmlEntities, normalizeForMatch } from '@/src/core/domain/text/text-utils'
import { normalizeEmail, normalizeSiren } from './suppression'

export type SiteClass = 'aucun' | 'parking' | 'construction' | 'faible' | 'correct'
export const SITE_CLASSES: readonly SiteClass[] = ['aucun', 'parking', 'construction', 'faible', 'correct']

/**
 * No site yet, whatever the domain: what the review at J+30 and J+60 looks at
 * again (QUAL-5). Same list as `lead_reviews_due` (migration 036).
 */
export const NO_SITE_CLASSES: readonly SiteClass[] = ['aucun', 'parking', 'construction']

/** A real site, poor or not; false when there is none, or it could not be read. */
export function hasSite(siteClass: SiteClass | null): boolean {
  return siteClass !== null && !NO_SITE_CLASSES.includes(siteClass)
}

// ─── Visible text ────────────────────────────────────────────────────────────

/** The text a visitor reads: no script, style or comment, entities decoded. */
export function visibleText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim()
}

// ─── SIREN ───────────────────────────────────────────────────────────────────

/** `123 456 789`, `123.456.789`, `123456789`, a SIRET (`… 00012`) — never glued to another digit. */
const SEPARATOR = '[ .\\u00a0\\u202f-]?'
const COMPANY_NUMBER = new RegExp(`(?<!\\d)(\\d{3})${SEPARATOR}(\\d{3})${SEPARATOR}(\\d{3})(?:${SEPARATOR}\\d{5})?(?!\\d)`, 'g')
/** The intra-community VAT number carries the SIREN: `FR 12 123456789`. */
const VAT_NUMBER = /\bFR\s?[0-9A-Z]{2}\s?(\d{3})\s?(\d{3})\s?(\d{3})(?!\d)/gi
/** What announces a company number, in the few words before it. */
const ANNOUNCED = /(?:siren|siret|r\.?\s?c\.?\s?s\b|\btva\b|immatricul|registre|identification)/i
const ANNOUNCE_REACH = 80
/** The legal form puts it after: « 123 456 789 RCS Lyon ». */
const REGISTERED_AFTER = /^[\s,–-]*(?:au\s+)?r\.?\s?c\.?\s?s\b/i

/** The SIRENs a page declares, each once. */
export function findSirens(text: string): string[] {
  const found = new Set<string>()
  for (const match of text.matchAll(COMPANY_NUMBER)) {
    const start = match.index ?? 0
    const end = start + match[0].length
    const announced = ANNOUNCED.test(text.slice(Math.max(0, start - ANNOUNCE_REACH), start)) || REGISTERED_AFTER.test(text.slice(end, end + ANNOUNCE_REACH))
    const siren = `${match[1]}${match[2]}${match[3]}`
    if (announced && normalizeSiren(siren)) found.add(siren)
  }
  for (const match of text.matchAll(VAT_NUMBER)) {
    const siren = `${match[1]}${match[2]}${match[3]}`
    if (normalizeSiren(siren)) found.add(siren)
  }
  return [...found]
}

// ─── E-mail addresses ────────────────────────────────────────────────────────

const EMAIL = /[a-z0-9][a-z0-9._%+-]{0,63}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}\b/gi
/** `logo@2x.png` has the shape of an address. */
const FILE_EXTENSION = /\.(?:png|jpe?g|gif|webp|svg|avif|ico|css|js)$/i

/** `www.exemple.fr` → `exemple.fr`: the form a site's addresses are compared to. */
export function siteHost(hostname: string): string {
  return hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '')
}

/** A page on one of these is not a site of one's own. */
const SOCIAL_PAGES = ['facebook.com', 'fb.com', 'instagram.com', 'linkedin.com', 'x.com', 'twitter.com', 'tiktok.com', 'youtube.com', 'pagesjaunes.fr', 'linktr.ee']

export const isSocialPage = (host: string): boolean => SOCIAL_PAGES.some((entry) => host === entry || host.endsWith(`.${entry}`))

/**
 * Whether `email` is at one of `hosts` or at a subdomain of one. Never at a
 * parent: a site at `dulac.wixsite.com` does not make `@wixsite.com` its own.
 * The domain read is always among the hosts, so `boutique.dulac.fr` still
 * takes `contact@dulac.fr` when `dulac.fr` is the domain read.
 */
export function isAtSite(email: string, hosts: readonly string[]): boolean {
  const domain = email.slice(email.lastIndexOf('@') + 1)
  return hosts.some((host) => domain === host || domain.endsWith(`.${host}`))
}

/**
 * The addresses a page publishes at one of `hosts` (R4), each once, in page
 * order: the links (`mailto:`) and the text alike, `&#64;` and `%40` decoded.
 */
export function findSiteEmails(html: string, hosts: readonly string[]): string[] {
  const decoded = decodeHtmlEntities(html).replace(/%40/gi, '@')
  const found = new Set<string>()
  for (const [raw] of decoded.matchAll(EMAIL)) {
    const email = normalizeEmail(raw)
    if (email && !FILE_EXTENSION.test(email) && isAtSite(email, hosts)) found.add(email)
  }
  return [...found]
}

/** A mailbox of the company rather than of a person: the one an e-mail goes to first. */
const GENERIC_MAILBOX =
  /^(?:contacts?|infos?|information|bonjour|hello|accueil|devis|commercial|secretariat|administration|admin|agence|office|mail|courrier|direction|service-?client|sav|reservations?)$/

export interface FoundEmail {
  email: string
  /** The page it was read on (R4). */
  page: string
}

/** The address to write to: a company mailbox if there is one, else the first found. */
export function pickEmail(found: readonly FoundEmail[]): FoundEmail | null {
  return found.find((entry) => GENERIC_MAILBOX.test(entry.email.slice(0, entry.email.indexOf('@')))) ?? found[0] ?? null
}

/** The longest address the base keeps (`site_url` and `email_page`, migration 035). */
export const MAX_ADDRESS_CHARS = 2048

/**
 * An address as the base can keep it. One too long carries a redirect's token:
 * the same page without its parameters, or else the site it is on.
 */
export function keptAddress(url: string): string {
  if (url.length <= MAX_ADDRESS_CHARS) return url
  const { origin, pathname } = new URL(url)
  const page = `${origin}${pathname}`
  return page.length <= MAX_ADDRESS_CHARS ? page : `${origin}/`
}

// ─── Pages worth reading ─────────────────────────────────────────────────────

const LEGAL_PAGE = /\b(?:mentions? legales?|informations? legales?|legal|cgv|cgu|conditions generales|impressum)\b/
const CONTACT_PAGE = /\b(?:contact|contactez nous|nous contacter|nous joindre)\b/
const ABOUT_PAGE = /\b(?:qui sommes nous|a propos|about|notre (?:entreprise|societe|histoire))\b/
const NOT_A_PAGE = /\.(?:pdf|docx?|jpe?g|png|gif|webp|zip)$/i
const ANCHOR = /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))[^>]*>([\s\S]*?)<\/a>/gi

/**
 * The pages of the same site where a legal notice or a contact is likely, the
 * legal notice first: it carries the SIREN and, often, the address.
 */
export function infoPageLinks(html: string, pageUrl: string, limit = 3): string[] {
  const ranked: Array<[number, string]> = []
  for (const { target, label } of ownLinks(html, pageUrl)) {
    const words = normalizeForMatch(`${decodeURIComponentSafe(target.pathname)} ${label}`)
    const rank = LEGAL_PAGE.test(words) ? 0 : CONTACT_PAGE.test(words) ? 1 : ABOUT_PAGE.test(words) ? 2 : -1
    if (rank >= 0) ranked.push([rank, target.toString()])
  }
  ranked.sort((a, b) => a[0] - b[0])
  return [...new Set(ranked.map(([, url]) => url))].slice(0, limit)
}

/** The page of one product, as Shopify, WooCommerce, Wix, Squarespace and PrestaShop write it. */
const PRODUCT_PAGE = /\/(?:(?:products?|produits?|product-page|shop\/p|boutique|shop)\/([^/]+)|(\d+-[^/]+)\.html)\/?$/i

/** The products a home shows first (P9f): one product reached by two paths is read once. */
export function productPageLinks(html: string, pageUrl: string, limit: number): string[] {
  const found = new Map<string, string>()
  for (const { target } of ownLinks(html, pageUrl)) {
    const slug = PRODUCT_PAGE.exec(target.pathname)
    const name = slug?.[1] ?? slug?.[2]
    if (name && !found.has(name)) found.set(name, target.toString())
  }
  return [...found.values()].slice(0, limit)
}

/** The links of a page to other pages of its own site, in page order. */
export function* ownLinks(html: string, pageUrl: string): Generator<{ target: URL; label: string }> {
  const base = new URL(pageUrl)
  const host = siteHost(base.hostname)
  for (const match of html.matchAll(ANCHOR)) {
    const href = (match[1] ?? match[2] ?? match[3] ?? '').trim()
    let target: URL
    try {
      target = new URL(decodeHtmlEntities(href), base)
    } catch {
      continue
    }
    if ((target.protocol !== 'http:' && target.protocol !== 'https:') || siteHost(target.hostname) !== host) continue
    if (NOT_A_PAGE.test(target.pathname) || target.pathname === base.pathname) continue
    target.hash = ''
    yield { target, label: visibleText(match[4]) }
  }
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value).replace(/[-_/]+/g, ' ')
  } catch {
    return value.replace(/[-_/]+/g, ' ')
  }
}

// ─── Class of the site ───────────────────────────────────────────────────────

export interface HomePage {
  /** The URL that answered, after the redirects. */
  url: string
  status: number
  contentType: string | null
  body: string
}

export interface HomeFacts {
  https: boolean
  html: boolean
  status: number
  title: string
  /** The title, normalized: a signature found there counts whatever the length of the page. */
  titleWords: string
  /** The host, normalized (`lamaclean com`): a title that is only the domain is a placeholder. */
  hostWords: string
  /** Normalized visible text, title included. */
  words: string
  wordCount: number
  /** Distinct pages of the same site the home links to. */
  internalPages: number
  hasViewport: boolean
}

export function homeFacts(page: HomePage): HomeFacts {
  const url = new URL(page.url)
  const html = /\b(?:text\/html|application\/xhtml)/i.test(page.contentType ?? '')
  const title = html ? visibleText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(page.body)?.[1] ?? '') : ''
  const text = html ? visibleText(page.body.replace(/<title[^>]*>[\s\S]*?<\/title>/i, ' ')) : ''
  const host = siteHost(url.hostname)
  const paths = new Set<string>()
  if (html) {
    for (const match of page.body.matchAll(ANCHOR)) {
      try {
        const target = new URL(decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? ''), url)
        if (siteHost(target.hostname) === host && target.pathname !== '/' && target.pathname !== url.pathname) paths.add(target.pathname)
      } catch {
        // An href that is not a URL links nowhere.
      }
    }
  }
  return {
    https: url.protocol === 'https:',
    html,
    status: page.status,
    title,
    titleWords: normalizeForMatch(title),
    hostWords: normalizeForMatch(host),
    words: normalizeForMatch(`${title} ${text}`),
    wordCount: text.split(' ').filter((word) => /[\p{L}\p{N}]/u.test(word)).length,
    internalPages: paths.size,
    hasViewport: html && /<meta[^>]+name=["']?viewport/i.test(page.body),
  }
}

// The signatures below come from the recette of 18/12/2026 on the real sites of
// one day: 179 candidate domains and 286 new .fr. Matched on normalized text
// (accents, case and punctuation folded), as whole words.

/** A bot check stands between us and the site: we do not know what is behind it. */
const CHALLENGE = ['just a moment', 'attention required', 'checking your browser', 'ddos guard']

/** Registrars, hosts and marketplaces showing a domain nobody has built on. */
const PARKED = [
  'parked domain',
  'domain is parked',
  'domaine est parque',
  'reserved domain',
  'domaine reserve',
  'nom de domaine reserve',
  'domaine a ete reserve',
  'domaine a vendre',
  'domaine est a vendre',
  'site web est a vendre',
  'domain for sale',
  'domain is for sale',
  'domain may be for sale',
  'buy this domain',
  'acheter ce domaine',
  'encherir sur le domaine',
  'highest bidder',
  'votre domaine a bien ete cree',
  'a bien ete cree avec lws',
  'en attente de validation',
  'parkpage',
  'sedoparking',
  'parkingcrew',
]

/**
 * What a page says when it announces a site itself, as it is matched and as a
 * reader would write it: the audit quotes these words, and only them (P10).
 * Precise enough to count in a title, whatever the page holds besides.
 */
const ANNOUNCED_TITLE: Readonly<Record<string, string>> = {
  'site en construction': 'site en construction',
  'site web en construction': 'site web en construction',
  'site internet en construction': 'site internet en construction',
  'page en construction': 'page en construction',
  'ce site est en construction': 'ce site est en construction',
  'site en cours de construction': 'site en cours de construction',
  'bientot disponible': 'bientôt disponible',
  'prochainement disponible': 'prochainement disponible',
  'bientot en ligne': 'bientôt en ligne',
  'coming soon': 'coming soon',
  'under construction': 'under construction',
}

/** The same in its text, where a real site would say more: only on a short page. */
const ANNOUNCED_TEXT: Readonly<Record<string, string>> = {
  ...ANNOUNCED_TITLE,
  'en construction': 'en construction',
  'en cours de construction': 'en cours de construction',
  'site en preparation': 'site en préparation',
  'arrive bientot': 'arrive bientôt',
  'arrive tres bientot': 'arrive très bientôt',
  'lancement bientot': 'lancement bientôt',
  'ouverture prochaine': 'ouverture prochaine',
}

/** Not open either, but nobody announces anything: a server's welcome page, a site down. */
const UNDER_CONSTRUCTION_TITLE = [
  ...Object.keys(ANNOUNCED_TITLE),
  'site en maintenance',
  'this site is brand new',
  'welcome to nginx',
  'apache2 debian default page',
  'index of',
]

/** Looser: only on a short page, where a real site would say more. */
const UNDER_CONSTRUCTION_TEXT = [
  ...UNDER_CONSTRUCTION_TITLE,
  ...Object.keys(ANNOUNCED_TEXT),
  'en maintenance',
  'maintenance mode',
  'it works',
  'bonjour tout le monde',
  'just another wordpress site',
  'un site utilisant wordpress',
  'hosted by',
]

/** Below this, a page says nothing whatever its words. */
const EMPTY_PAGE_WORDS = 30
/** A text signature counts only on a short page: a real site may well say « en construction » once. */
const SIGNATURE_PAGE_WORDS = 300
/** A home this short, or one of the other signs, makes a weak site. */
const WEAK_SITE_WORDS = 300
const WEAK_SITE_PAGES = 3

const hasAny = (words: string, signatures: readonly string[]) => signatures.some((signature) => ` ${words} `.includes(` ${signature} `))

/** A title that is only the domain, or a hosting welcome: nobody has written anything yet. */
function isPlaceholderTitle(facts: HomeFacts): boolean {
  return [facts.hostWords, `bienvenue sur ${facts.hostWords}`, `welcome to ${facts.hostWords}`, 'wordpress'].includes(facts.titleWords)
}

/** Null: a bot check hides the site. */
export function classifySite(facts: HomeFacts): SiteClass | null {
  if (hasAny(facts.titleWords, CHALLENGE)) return null
  if (!facts.html || facts.status >= 400) return 'aucun'
  const short = facts.wordCount < SIGNATURE_PAGE_WORDS
  const forSale = facts.titleWords.includes(facts.hostWords) && /\b(?:a vendre|en vente|for sale)\b/.test(facts.titleWords)
  if (forSale || hasAny(facts.titleWords, PARKED) || (short && hasAny(facts.words, PARKED))) return 'parking'
  if (
    hasAny(facts.titleWords, UNDER_CONSTRUCTION_TITLE) ||
    facts.wordCount < EMPTY_PAGE_WORDS ||
    (short && (isPlaceholderTitle(facts) || hasAny(facts.words, UNDER_CONSTRUCTION_TEXT)))
  ) {
    return 'construction'
  }
  if (
    facts.wordCount < WEAK_SITE_WORDS ||
    facts.internalPages < WEAK_SITE_PAGES ||
    !facts.hasViewport ||
    !facts.https ||
    facts.title === ''
  ) {
    return 'faible'
  }
  return 'correct'
}

// ─── What the audit looks at (P8) ────────────────────────────────────────────

/** What the page says of the site to come, in the words of ANNOUNCED_TEXT; null when it announces nothing. */
export function announcement(facts: HomeFacts): string | null {
  const said = (words: string, among: Readonly<Record<string, string>>) => Object.entries(among).find(([signature]) => hasAny(words, [signature]))?.[1] ?? null
  return said(facts.titleWords, ANNOUNCED_TITLE) ?? (facts.wordCount < SIGNATURE_PAGE_WORDS ? said(facts.words, ANNOUNCED_TEXT) : null)
}

/** `announced`: the page says a site is coming; `hidden`: it asks search engines to stay out, and says little. */
export type SiteState = 'open' | 'announced' | 'hidden'

/**
 * What an audit can speak of. A site open to the public, or one being prepared,
 * which is not blamed for its waiting page (P10). Null: a server's welcome page, an
 * empty one, a site down — nothing says what is coming.
 */
export function siteState(facts: HomeFacts, robotsNoindex: boolean): SiteState | null {
  const siteClass = classifySite(facts)
  if (siteClass === 'construction') return announcement(facts) === null ? null : 'announced'
  if (!hasSite(siteClass)) return null
  return robotsNoindex && facts.wordCount < WEAK_SITE_WORDS ? 'hidden' : 'open'
}

/** Words of a title that say nothing about the business. */
const TITLE_FILLER = new Set(['accueil', 'home', 'homepage', 'bienvenue', 'welcome', 'site', 'page', 'officiel', 'www', 'index', 'sarl', 'sas', 'sasu', 'eurl'])

/** Whether a title says something besides the name of the site: « Accueil - Dulac » on dulac.fr does not. */
export function titleSaysMore(title: string, hostname: string): boolean {
  const host = siteHost(hostname)
  // `atelier-dulac.fr` → `atelierdulac`: a word of the title found in it is the name.
  const name = host.slice(0, host.lastIndexOf('.')).replace(/[^a-z0-9]/g, '')
  const extension = host.slice(host.lastIndexOf('.') + 1)
  return normalizeForMatch(title)
    .split(' ')
    .some((word) => word.length > 2 && word !== extension && !TITLE_FILLER.has(word) && !name.includes(word))
}

/** `01 23 45 67 89`, `01.23.45.67.89`, `+33 1 23 45 67 89` — never inside a longer number. */
const FRENCH_PHONE = /(?<![\d.])(?:\+33[ .\u00a0\u202f-]?(?:\(0\)[ .\u00a0\u202f]?)?|0)[1-9](?:[ .\u00a0\u202f-]?\d{2}){4}(?!\d)/
const PHONE_LINK = /href\s*=\s*["']?\s*tel:/i

/** Every French number a page shows or links to, as ten digits: « 0612345678 ». */
export function findPhones(html: string): string[] {
  const linked = [...html.matchAll(/href\s*=\s*["']?\s*tel:([^"'>]+)/gi)].map(([, number]) => decodeHtmlEntities(number).replace(/%20/g, ' '))
  const found = new Set<string>()
  for (const [number] of [...linked, visibleText(html)].join(' | ').matchAll(new RegExp(FRENCH_PHONE, 'g'))) {
    found.add(`0${number.replace(/^\+33|\(0\)|\D/g, '').replace(/^0/, '')}`)
  }
  return [...found]
}

/** Whether a phone number shown on the page can be tapped to call; null when the page shows none. */
export function phoneTappable(html: string): boolean | null {
  if (PHONE_LINK.test(html)) return true
  return FRENCH_PHONE.test(visibleText(html)) ? false : null
}
