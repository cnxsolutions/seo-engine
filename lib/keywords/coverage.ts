// ─────────────────────────────────────────────────────────────────────────────
// Is a subject already carried by a page of the site? (M4, MOT-4, R4)
// SEO Engine - Pure: Search Console first, then the inventory.
// ─────────────────────────────────────────────────────────────────────────────
//
// A measure beats a resemblance (lib/planning/brief-plan.ts says why):
//
//   1. Search Console shows a page of the site at position 20 or better on the
//      subject → covered by that page. A new page would take its signals; M6
//      reinforces it instead (MES-2). « On the subject » is the average over
//      its searches, weighted by appearances: « développement de site internet
//      à sens », 15th for 14 appearances, does not carry « création site web
//      sens », 35th to 70th for 280 (real case, replay of 2026-12-23).
//   2. A page declares the subject's main keyword as its own, or its TITLE
//      claims it (titleClaims) → covered by that page.
//
// A subject that names a town is covered in that town only: the page shown on
// « agence ia » in Troyes says nothing of « agence ia reims ».
//
// The position of the best placed page, whatever it is, also feeds the score's « chances » (src/core/domain/keywords/score.ts).

import type { QueryPageStat } from '@/lib/google/performance'
import { keywordMatcher, titleClaims } from '@/lib/planning/distinct-angle'
import { normalizeInventoryPath, servesItsOwnUrl, type InventoryEntry, type SiteInventory } from '@/src/core/domain/existing/inventory'
import { shortWordsOf } from '@/src/core/domain/keywords/selection'
import { readTowns, townForms, type Town } from '@/src/core/domain/keywords/towns'

/** Page 2 at worst: within reach of the first page, it is the page to reinforce. */
export const COVERED_POSITION = 20

/** Fewer appearances than this over the window say nothing: the owner's own searches, a one-off. */
export const MIN_COVERAGE_IMPRESSIONS = 10

export interface CoverageContext {
  inventory: SiteInventory
  /** Search Console (page, query) couples over the planning window; empty without Search Console. */
  stats: readonly QueryPageStat[]
  towns: readonly Town[]
  brand: string
}

export interface Coverage {
  /** The path of the page that carries the subject, or null. */
  coveredBy: string | null
  evidence: string[]
  /** Where Search Console shows the site's best placed page on the subject. */
  sitePosition: number | null
}

/** The same search, reworded: keywordsAreEquivalent, and « permis b » is not « permis c ». */
export function searchMatcher(towns: readonly Town[]): (a: string, b: string) => boolean {
  const equivalent = keywordMatcher(townForms(towns))
  const shortWords = (text: string) => shortWordsOf(readTowns(text, towns).rest).join(' ')
  return (a, b) => equivalent(a, b) && shortWords(a) === shortWords(b)
}

/** Reads the site once, then answers for each subject of a research: hundreds of them, thousands of searches. */
export function coverageReader(context: CoverageContext): (subject: { main: string; variants: readonly string[] }) => Coverage {
  const { towns } = context
  const sameSearch = searchMatcher(towns)
  const searches = searchesOf(context.stats, towns)
  const pageWithTitleOn = titleClaims({ inventory: context.inventory, cityNames: townForms(towns), brand: context.brand })
  const pages = new Map(
    context.inventory.entries.map((entry) => {
      const text = `${entry.focusKeyword ?? ''} ${entry.title ?? ''} ${entry.path}`
      return [entry, { towns: readTowns(text, towns).towns, shortWords: shortWordsOf(text) }]
    })
  )

  return ({ main, variants }) => {
    const subjectTowns = readTowns(main, towns).towns
    const inTown = (named: readonly string[]) => subjectTowns.length === 0 || named.some((town) => subjectTowns.includes(town))

    const best = bestPage([main, ...variants], searches.filter((search) => inTown(search.towns)), sameSearch)
    const sitePosition = best ? round1(best.position) : null
    if (best && best.position <= COVERED_POSITION) {
      const others = best.queries - 1
      const named = `« ${best.query} »${others > 0 ? ` et ${others} autre${others > 1 ? 's' : ''} recherche${others > 1 ? 's' : ''}` : ''}`
      return {
        coveredBy: best.path,
        evidence: [`${named} : position ${formatPosition(best.position)} sur ${best.path} (Search Console, ${best.impressions} impressions en 90 jours).`],
        sitePosition,
      }
    }

    // « Couvreur Marne … à Châlons » claims nothing about Mairy-sur-Marne; a page that names no town may serve them all.
    const servesIt = (entry: InventoryEntry) => {
      const named = pages.get(entry)?.towns ?? []
      return named.length === 0 || inTown(named)
    }
    const shortWords = shortWordsOf(readTowns(main, towns).rest)
    const page =
      context.inventory.entries.find(
        (entry) => entry.coversTopic && servesItsOwnUrl(entry) && entry.focusKeyword && servesIt(entry) && sameSearch(entry.focusKeyword, main)
      ) ?? pageWithTitleOn(main, (entry) => servesIt(entry) && shortWords.every((word) => pages.get(entry)?.shortWords.includes(word)))
    if (!page) return { coveredBy: null, evidence: [], sitePosition }

    const path = normalizeInventoryPath(page.path)
    const title = (page.title ?? '').trim()
    return { coveredBy: path, evidence: [`${path}${title ? ` (« ${title} »)` : ''} porte déjà « ${main} ».`], sitePosition }
  }
}

/** A search the site appears on, and every page it shows there. */
interface SiteSearch {
  query: string
  towns: readonly string[]
  shown: QueryPageStat[]
}

function searchesOf(stats: readonly QueryPageStat[], towns: readonly Town[]): SiteSearch[] {
  const searches = new Map<string, SiteSearch>()
  for (const stat of stats) {
    const search = searches.get(stat.query)
    if (search) search.shown.push(stat)
    else searches.set(stat.query, { query: stat.query, towns: readTowns(stat.query, towns).towns, shown: [stat] })
  }
  return [...searches.values()]
}

interface PageOnSubject {
  path: string
  /** Average over its searches of the subject, weighted by appearances. */
  position: number
  impressions: number
  queries: number
  /** The search it appears on most. */
  query: string
}

/** The page of the site best placed on a subject's searches, among those that really appear on it. */
function bestPage(
  keywords: readonly string[],
  searches: readonly SiteSearch[],
  sameSearch: (a: string, b: string) => boolean
): PageOnSubject | null {
  const pages = new Map<string, QueryPageStat[]>()
  for (const { query, shown } of searches) {
    if (!keywords.some((keyword) => sameSearch(keyword, query))) continue
    for (const stat of shown) {
      const path = pathOf(stat.pageUrl)
      pages.set(path, [...(pages.get(path) ?? []), stat])
    }
  }
  let best: PageOnSubject | null = null
  for (const [path, shown] of pages) {
    const impressions = shown.reduce((sum, stat) => sum + stat.impressions, 0)
    if (impressions < MIN_COVERAGE_IMPRESSIONS) continue
    const position = shown.reduce((sum, stat) => sum + stat.position * stat.impressions, 0) / impressions
    if (best && position >= best.position) continue
    const lead = shown.reduce((top, stat) => (stat.impressions > top.impressions ? stat : top))
    best = { path, position, impressions, queries: shown.length, query: lead.query }
  }
  return best
}

function pathOf(url: string): string {
  try {
    return normalizeInventoryPath(new URL(url).pathname)
  } catch {
    return normalizeInventoryPath(url)
  }
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function formatPosition(value: number): string {
  return String(round1(value)).replace('.', ',')
}
