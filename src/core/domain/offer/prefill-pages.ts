// ─────────────────────────────────────────────────────────────────────────────
// Les pages du site que le pré-remplissage de la fiche offre lit (M1, OFF-2)
// ─────────────────────────────────────────────────────────────────────────────
//
// La fiche décrit ce que l'entreprise dit d'elle-même. Elle se lit donc sur les
// pages qu'elle a écrites, jamais sur celles du moteur : ces dernières sont
// précisément le contenu générique que la fiche doit corriger, et un fait
// qu'elles auraient inventé reviendrait par la fiche avec le sceau « validé ».
//
// Une douzaine de pages suffit : l'accueil, puis celles qui parlent de
// l'activité de la campagne (un site en porte parfois trois), puis celles où
// une entreprise met ses faits (services, tarifs, réalisations, à propos,
// contact). Les pages légales et de compte n'apprennent rien sur l'offre.
//
// Deux pages au plus par rubrique (`/couvreur/…`, `/v/…`) : une rubrique de
// pages modèles — une par ville, une par client d'une plateforme — remplirait
// sinon la douzaine à elle seule, avec douze fois le même texte. Recette du
// 23/12 sur la production : flowyne.com donnait dix vitrines de ses clients.

import { contentTokens, normalizeForMatch } from '@/src/core/domain/text/text-utils'

export interface PrefillPageRow {
  path: string | null
  url: string | null
  title: string | null
  meta_description: string | null
  h1: string | null
  h2s: string[] | null
  content_excerpt: string | null
  origin: string | null
  generation_id: string | null
  robots_noindex: boolean | null
}

export interface PrefillPage {
  path: string
  title: string
  h1: string
  metaDescription: string
  headings: string[]
  excerpt: string
}

export const PREFILL_MAX_PAGES = 12
/** Par page : assez pour un paragraphe de présentation et une liste de services. */
export const PREFILL_EXCERPT_CHARS = 1500
const MAX_HEADINGS = 12
const MAX_PER_SECTION = 2

const NO_OFFER_PATH = /(mentions?-legales|politique|confidentialite|privacy|cookies?|cgv|cgu|conditions-generales|plan-du-site|sitemap|rgpd|legal|auth|login|connexion|inscription|mon-compte|panier|cart)/
const FACT_PATH = /(service|prestation|offre|tarif|prix|realisation|reference|projet|portfolio|a-propos|qui-sommes|entreprise|agence|equipe|histoire|contact|garantie|avis|temoignage|certification|label|zone|intervention)/
const LISTING_PATH = /(\/blog\/|\/actualites?\/|\/news\/|\/article\/|\/\d{4}\/)/

function normalizedPath(row: PrefillPageRow): string {
  const raw = (row.path ?? '').trim()
  if (!raw || raw === '/') return '/'
  return `/${raw.replace(/^\/+/, '').replace(/\/+$/, '')}`
}

/**
 * La rubrique d'une page : `/couvreur/sarry` → `couvreur`. Au premier niveau,
 * une famille de pages modèles se reconnaît à son premier mot : `/boutiques-lyon`
 * et `/boutiques-nice` → `boutiques-`. Un mot seul (`/tarifs`) est sa rubrique.
 */
function sectionOf(path: string): string {
  const segments = path.split('/').filter(Boolean)
  if (segments.length === 0) return '/'
  if (segments.length > 1) return segments[0]
  const words = segments[0].split('-')
  return words.length > 1 ? `${words[0]}-` : segments[0]
}

/**
 * Les pages à lire, dans l'ordre où le modèle les verra.
 *
 * `enginePaths` : les adresses que le moteur a lui-même produites. Une page
 * publiée par le moteur puis revue par le crawler repasse en origine 'crawl'
 * (lib/analyzer/to-site-pages.ts) ; son adresse la trahit encore.
 */
export function pickPrefillPages(
  rows: readonly PrefillPageRow[],
  opts: { campaignTerms: readonly string[]; enginePaths: ReadonlySet<string>; max?: number },
): PrefillPage[] {
  const terms = new Set(opts.campaignTerms.flatMap((term) => contentTokens(term)))
  const max = opts.max ?? PREFILL_MAX_PAGES

  const scored = rows.flatMap((row) => {
    const path = normalizedPath(row)
    if (row.origin === 'engine' || row.generation_id) return []
    if (row.robots_noindex) return []
    if (opts.enginePaths.has(path)) return []
    // « /Mentions-Légales/ » → « mentions-legales » : les motifs ci-dessus lisent un slug plat.
    const folded = normalizeForMatch(path).replace(/ /g, '-')
    if (NO_OFFER_PATH.test(folded)) return []
    const text = [row.title, row.h1, row.meta_description, row.content_excerpt].filter(Boolean).join(' ')
    if (!text.trim()) return []

    const pageTerms = new Set(contentTokens(`${path.replace(/[/-]+/g, ' ')} ${row.title ?? ''} ${row.h1 ?? ''} ${row.meta_description ?? ''}`))
    let matches = 0
    for (const term of terms) if (pageTerms.has(term)) matches += 1

    const score =
      (path === '/' ? 100 : 0) +
      matches * 10 +
      (FACT_PATH.test(folded) ? 20 : 0) -
      (LISTING_PATH.test(`${path}/`) ? 15 : 0) -
      path.split('/').filter(Boolean).length * 2

    return [{ row, path, score }]
  })

  scored.sort((a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path))

  const perSection = new Map<string, number>()
  const kept = scored.filter(({ path }) => {
    const section = sectionOf(path)
    const count = perSection.get(section) ?? 0
    if (count >= MAX_PER_SECTION) return false
    perSection.set(section, count + 1)
    return true
  })

  return kept.slice(0, max).map(({ row, path }) => ({
    path,
    title: (row.title ?? '').trim(),
    h1: (row.h1 ?? '').trim(),
    metaDescription: (row.meta_description ?? '').trim(),
    headings: (row.h2s ?? []).map((heading) => heading.trim()).filter(Boolean).slice(0, MAX_HEADINGS),
    excerpt: (row.content_excerpt ?? '').replace(/\s+/g, ' ').trim().slice(0, PREFILL_EXCERPT_CHARS),
  }))
}
