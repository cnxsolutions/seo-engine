// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — reading a prospect's site
// docs/cadrage-leads.md QUAL-1 to QUAL-3, R4, R5, R12 (P3)
// ─────────────────────────────────────────────────────────────────────────────
//
// A handful of pages per domain, through the network guard ONLY (R12): its
// robots.txt, its home, then up to three pages where a legal notice or a
// contact is likely. It stops as soon as it holds a SIREN and an address.
//
// The robot says who it is (READER_USER_AGENT) and keeps out of what
// robots.txt closes to it. A robots.txt the server cannot serve (5xx, or no
// answer at all) closes the site, as RFC 9309 asks.
//
// Nothing read here is logged: the caller gets a class, SIRENs, and at most one
// address with the page it was read on (R4, R14).
//
// `auditSite` is the second read, for the mini-audit (P4, AUD-1): the same
// robot, the same robots.txt, the same guard; the home measured on the
// crawler's ruler (lib/analyzer/crawler.ts `parsePage`), and its sitemap
// counted.

import { extractUrlsFromSitemap, isSameSite, parsePage } from '@/lib/analyzer/crawler'
import type { SiteObservation } from '@/src/core/domain/leads/audit'
import { guardedFetch, type GuardedFetchOptions, type GuardedResponse } from '@/src/adapters/infrastructure/http/guarded-fetch'
import { addressAppearsIn, nameAppearsIn } from '@/src/core/domain/leads/domains'
import { shelfOf, type Shelf } from '@/src/core/domain/leads/shelf'
import { robotsAllows, robotsRules, type RobotsRule } from '@/src/core/domain/leads/robots'
import {
  announcement,
  classifySite,
  findPhones,
  findSirens,
  findSiteEmails,
  homeFacts,
  infoPageLinks,
  isSocialPage,
  keptAddress,
  ownLinks,
  phoneTappable,
  pickEmail,
  productPageLinks,
  siteHost,
  siteState,
  titleSaysMore,
  visibleText,
  type FoundEmail,
  type SiteClass,
} from '@/src/core/domain/leads/site'

/** The product token robots.txt files name us by. */
export const READER_AGENT = 'CNXBot'
export const READER_USER_AGENT = `Mozilla/5.0 (compatible; ${READER_AGENT}/1.0; +https://cnx-solutions.fr)`

/** Pages read after the home, at most. */
const INFO_PAGES = 3
/** Past this, a domain gets no new request: the night has thousands of them. */
const DOMAIN_BUDGET_MS = 30_000
const PAGE_LIMITS = { timeoutMs: 10_000, maxBytes: 1_000_000 }
const ROBOTS_LIMITS = { timeoutMs: 5_000, maxBytes: 100_000, accept: 'text/plain' }

/** Where a domain that only forwards to someone else's page ends up. */
const MARKETPLACES = [
  'sedo.com', 'dan.com', 'afternic.com', 'hugedomains.com', 'parkingcrew.net', 'bodis.com', 'sav.com', 'atom.com',
  'undeveloped.com', 'godaddy.com', 'dynadot.com', 'premiumdomains.com', 'nicsell.com',
]

/** The company a domain was tried for: what its site is searched for. */
export interface SoughtCompany {
  name: string
  street: string | null
  postalCode: string | null
  city: string | null
}

export interface SiteReading {
  /** Null: robots.txt closed the home to us. */
  siteClass: SiteClass | null
  /** The URL the home answered from. */
  siteUrl: string | null
  sirensFound: string[]
  email: FoundEmail | null
  /** The company's name and town were on the pages read — only when a company was given. */
  nameSeen: boolean | null
  /** The address of its head office was on the pages read — only when a company was given. */
  addressSeen: boolean | null
}

export interface SiteReaderDeps {
  fetch(url: string, options: GuardedFetchOptions): Promise<GuardedResponse>
  now(): number
}

const defaultDeps: SiteReaderDeps = {
  fetch: (url, options) => guardedFetch(url, options),
  now: () => Date.now(),
}

const NOTHING: SiteReading = { siteClass: 'aucun', siteUrl: null, sirensFound: [], email: null, nameSeen: null, addressSeen: null }

export async function readSite(
  domain: string,
  company: SoughtCompany | null,
  deps: SiteReaderDeps = defaultDeps,
): Promise<SiteReading> {
  const started = deps.now()
  const robots = new Map<string, RobotsRule[] | 'closed' | 'unreachable'>()
  const get = (url: string, limits: Omit<GuardedFetchOptions, 'userAgent'>) => deps.fetch(url, { userAgent: READER_USER_AGENT, ...limits })

  const allowed = async (url: URL): Promise<boolean> => {
    if (!robots.has(url.origin)) robots.set(url.origin, await robotsOf(url.origin, get))
    const rules = robots.get(url.origin)
    return Array.isArray(rules) && robotsAllows(rules, `${url.pathname}${url.search}`)
  }

  // https first; http only when https cannot be reached at all.
  let origin = `https://${domain}`
  let rules = await robotsOf(origin, get)
  if (rules === 'unreachable') {
    origin = `http://${domain}`
    rules = await robotsOf(origin, get)
  }
  if (rules === 'unreachable') return NOTHING
  robots.set(origin, rules)
  if (!(await allowed(new URL(`${origin}/`)))) return { ...NOTHING, siteClass: null }

  let home: GuardedResponse
  try {
    home = await get(`${origin}/`, PAGE_LIMITS)
  } catch {
    return NOTHING
  }

  const siteUrl = keptAddress(home.url)
  const landed = siteHost(new URL(home.url).hostname)
  if (isOneOf(landed, MARKETPLACES)) return { ...NOTHING, siteClass: 'parking', siteUrl }
  if (isSocialPage(landed)) return { ...NOTHING, siteUrl }

  const siteClass = classifySite(homeFacts(home))
  const hosts = [...new Set([siteHost(domain), landed])]
  const sirens = new Set(findSirens(visibleText(home.body)))
  const emails: FoundEmail[] = findSiteEmails(home.body, hosts).map((email) => ({ email, page: siteUrl }))
  const texts = [visibleText(home.body)]

  if (siteClass === 'construction' || siteClass === 'faible' || siteClass === 'correct') {
    for (const link of infoPageLinks(home.body, home.url, INFO_PAGES)) {
      if ((sirens.size > 0 && emails.length > 0) || deps.now() - started > DOMAIN_BUDGET_MS) break
      if (!(await allowed(new URL(link)))) continue
      let page: GuardedResponse
      try {
        page = await get(link, PAGE_LIMITS)
      } catch {
        continue
      }
      if (page.status >= 400 || !/\b(?:text\/html|application\/xhtml)/i.test(page.contentType ?? '')) continue
      const text = visibleText(page.body)
      texts.push(text)
      for (const siren of findSirens(text)) sirens.add(siren)
      for (const email of findSiteEmails(page.body, hosts)) {
        if (!emails.some((entry) => entry.email === email)) emails.push({ email, page: keptAddress(page.url) })
      }
    }
  }

  const text = texts.join(' ')
  return {
    siteClass,
    siteUrl,
    sirensFound: [...sirens],
    email: pickEmail(emails),
    nameSeen: company ? nameAppearsIn(text, company.name, company.city) : null,
    addressSeen: company ? addressAppearsIn(text, company) : null,
  }
}

// ─── The audit's read (P4) ───────────────────────────────────────────────────

const SITEMAP_LIMITS = { timeoutMs: 10_000, maxBytes: 5_000_000, accept: 'application/xml,text/xml;q=0.9,*/*;q=0.5' }
const SITEMAPS = ['/sitemap.xml', '/sitemap_index.xml', '/wp-sitemap.xml']

/**
 * The home of a site and its sitemap, measured for the audit, with what it is:
 * open, or being prepared (P10). Null when the site cannot be audited: closed by
 * robots.txt, unreachable, not answering a page, or a page nobody wrote.
 */
export async function auditSite(siteUrl: string, deps: SiteReaderDeps = defaultDeps): Promise<SiteObservation | null> {
  return (await observe(siteUrl, deps))?.site ?? null
}

/** The same for an online shop, with what it has on its shelves for a product (P9f, F2). */
export async function auditShop(siteUrl: string, product: string, deps: SiteReaderDeps = defaultDeps): Promise<{ site: SiteObservation; shelf: Shelf } | null> {
  const seen = await observe(siteUrl, deps)
  if (!seen) return null
  const links = [...ownLinks(seen.home.body, seen.home.url)].map(({ target, label }) => ({ url: target.toString(), label }))
  return { site: seen.site, shelf: shelfOf({ listed: seen.listed?.whole ? seen.listed.pages : null, links, title: seen.site.title }, product) }
}

async function observe(siteUrl: string, deps: SiteReaderDeps): Promise<{ site: SiteObservation; home: GuardedResponse; listed: Sitemap | null } | null> {
  const get: Get = (url, limits) => deps.fetch(url, { userAgent: READER_USER_AGENT, ...limits })
  const allowed = robotsGate(get)

  let start: URL
  try {
    start = new URL(siteUrl)
  } catch {
    return null
  }
  if (!(await allowed(start))) return null

  const started = deps.now()
  let home: GuardedResponse
  try {
    home = await get(start.toString(), PAGE_LIMITS)
  } catch {
    return null
  }
  const responseMs = deps.now() - started
  const facts = homeFacts(home)
  if (!facts.html || home.status >= 400) return null
  // A redirect to another site is checked against that site's robots.txt too.
  if (!(await allowed(new URL(home.url)))) return null

  const origin = new URL(home.url).origin
  const page = parsePage(home.body, home.url, origin)
  const state = siteState(facts, page.robotsNoindex)
  if (!state) return null
  const listed = await readSitemap(origin, get, allowed)
  const site: SiteObservation = {
    state,
    announcement: state === 'announced' ? announcement(facts) : null,
    siteUrl: home.url,
    https: facts.https,
    responseMs,
    title: facts.title,
    titleSaysMore: titleSaysMore(facts.title, new URL(home.url).hostname),
    metaDescription: visibleText(page.metaDescription),
    wordCount: facts.wordCount,
    internalPages: facts.internalPages,
    sitemapPages: listed && listed.pages.length,
    hasViewport: facts.hasViewport,
    robotsNoindex: page.robotsNoindex,
    phoneTappable: phoneTappable(home.body),
  }
  return { site, home, listed }
}

interface Sitemap {
  pages: string[]
  /** Every part of it was read. */
  whole: boolean
}

/** The pages of the site its sitemap lists, nested sitemaps included; null when it has none we may read. */
async function readSitemap(origin: string, get: Get, allowed: (url: URL) => Promise<boolean>): Promise<Sitemap | null> {
  let missed = 0
  const fetchSitemap = async (url: string): Promise<string | null> => {
    const xml = await readXml(url)
    if (xml === null) missed += 1
    return xml
  }
  const readXml = async (url: string): Promise<string | null> => {
    try {
      if (!(await allowed(new URL(url)))) return null
      const response = await get(url, SITEMAP_LIMITS)
      return response.status >= 200 && response.status < 300 ? response.body : null
    } catch {
      return null
    }
  }
  for (const path of SITEMAPS) {
    missed = 0
    const xml = await readXml(`${origin}${path}`)
    if (!xml) continue
    const entries = await extractUrlsFromSitemap(xml, origin, fetchSitemap)
    const pages = entries.filter((entry) => isSameSite(entry.url, origin)).map(({ url }) => url)
    if (pages.length > 0) return { pages, whole: missed === 0 }
  }
  return null
}

// ─── The words of a site (P9a, P9f) ──────────────────────────────────────────

/** What a site says of its business, and how Google Maps would recognise it. */
export interface SiteWords {
  /** Its title, its description and its text, the home first. */
  text: string
  hosts: string[]
  phones: string[]
}

/** The home says the trade, the other pages the town, the products what a shop sells: each has its share. */
const HOME_CHARS = 5_000
const INFO_PAGE_CHARS = 1_500
const PRODUCT_PAGES = 3
const PRODUCT_PAGE_CHARS = 700

/** The home, the pages that say who and where, and a few products; null when the site cannot be read. */
export async function readSiteWords(siteUrl: string, deps: SiteReaderDeps = defaultDeps): Promise<SiteWords | null> {
  if (!URL.canParse(siteUrl)) return null
  const read = pageReader(deps)
  const home = await read(siteUrl)
  if (!home) return null
  const infoPages = await readAll(infoPageLinks(home.body, home.url, INFO_PAGES), read)
  const products = await readAll(productPageLinks(home.body, home.url, PRODUCT_PAGES), read)
  return {
    text: [
      homeText(home, HOME_CHARS),
      ...infoPages.map((page) => visibleText(page.body).slice(0, INFO_PAGE_CHARS)),
      ...products.map((page) => visibleText(page.body).slice(0, PRODUCT_PAGE_CHARS)),
    ].join('\n').trim(),
    hosts: [...new Set([siteUrl, home.url].map((url) => siteHost(new URL(url).hostname)))],
    phones: [...new Set([home, ...infoPages].flatMap((page) => findPhones(page.body)))],
  }
}

/** A home alone, for whoever stands on the same page of results; null when it cannot be read. */
export async function readHomeWords(siteUrl: string, chars: number, deps: SiteReaderDeps = defaultDeps): Promise<string | null> {
  if (!URL.canParse(siteUrl)) return null
  const home = await pageReader(deps)(siteUrl)
  return home && homeText(home, chars)
}

/** Its description, then its title and its text. */
function homeText(home: GuardedResponse, chars: number): string {
  const description = visibleText(parsePage(home.body, home.url, new URL(home.url).origin).metaDescription)
  return `${description}\n${visibleText(home.body).slice(0, chars)}`
}

type PageReader = (url: string) => Promise<GuardedResponse | null>

async function readAll(urls: readonly string[], read: PageReader): Promise<GuardedResponse[]> {
  const pages: GuardedResponse[] = []
  for (const url of urls) {
    const page = await read(url)
    if (page) pages.push(page)
  }
  return pages
}

/** A page of HTML robots.txt lets us read, or null. */
function pageReader(deps: SiteReaderDeps): PageReader {
  const get: Get = (url, limits) => deps.fetch(url, { userAgent: READER_USER_AGENT, ...limits })
  const allowed = robotsGate(get)
  return async (url) => {
    if (!(await allowed(new URL(url)))) return null
    const page = await get(url, PAGE_LIMITS).catch(() => null)
    const readable = page !== null && page.status < 400 && /\b(?:text\/html|application\/xhtml)/i.test(page.contentType ?? '')
    // A redirect to another site is checked against that site's robots.txt too.
    return readable && (await allowed(new URL(page.url))) ? page : null
  }
}

type Get = (url: string, limits: Omit<GuardedFetchOptions, 'userAgent'>) => Promise<GuardedResponse>

/** Whether robots.txt lets us read an address, each site's file asked once. */
function robotsGate(get: Get): (url: URL) => Promise<boolean> {
  const robots = new Map<string, RobotsRule[] | 'closed' | 'unreachable'>()
  return async (url) => {
    if (!robots.has(url.origin)) robots.set(url.origin, await robotsOf(url.origin, get))
    const rules = robots.get(url.origin)
    return Array.isArray(rules) && robotsAllows(rules, `${url.pathname}${url.search}`)
  }
}

/** The rules of an origin; `unreachable` when nothing answers there at all. */
async function robotsOf(origin: string, get: Get): Promise<RobotsRule[] | 'closed' | 'unreachable'> {
  let response: GuardedResponse
  try {
    response = await get(`${origin}/robots.txt`, ROBOTS_LIMITS)
  } catch {
    // No answer, or an internal address the guard refused: no site of the Internet either way.
    return 'unreachable'
  }
  if (response.status >= 500) return 'closed'
  if (response.status >= 400) return []
  return robotsRules(response.body, READER_AGENT)
}

function isOneOf(host: string, hosts: readonly string[]): boolean {
  return hosts.some((entry) => host === entry || host.endsWith(`.${entry}`))
}
