// ─────────────────────────────────────────────────────────────────────────────
// Two keywords, one search?
// SEO Engine - Planning
// ─────────────────────────────────────────────────────────────────────────────
//
// Ce que le chantier appelle « le meme sujet » : deux mots-cles equivalents, un
// mot-cle lu dans sa commune, une page du site dont le titre vise deja ce
// mot-cle. Le tri des recherches, le plan et le remplacement d'un sujet pris
// posent les memes questions, ici et nulle part ailleurs (lib/keywords/coverage.ts).
//
// PURETE. Ce module ne lit rien et n'appelle rien : ni base, ni modele, ni
// horloge.

import { normalizeInventoryPath, servesItsOwnUrl, type InventoryEntry, type SiteInventory } from '@/src/core/domain/existing/inventory'
import { contentTokens, jaccardIndex, normalizeForMatch } from '@/src/core/domain/text/text-utils'

// ─── L'equivalence de deux mots-cles ────────────────────────────────────────

/**
 * Seuil de Jaccard au-dela duquel deux mots-cles sont le meme sujet.
 *
 * 0.8 sur des sacs de mots de deux a six termes : un mot ajoute a un mot-cle de
 * cinq ne change pas la page (« renovation salle bain complete » + « prix »),
 * un mot ajoute a un mot-cle de deux en fait une autre (« plombier » +
 * « urgence »).
 */
export const KEYWORD_EQUIVALENCE_THRESHOLD = 0.8

/**
 * Deux mots-cles visent-ils la meme requete ?
 *
 * Normalises (casse, accents, ponctuation), puis compares comme sacs de mots
 * THEMATIQUES : mots vides, mots de deux lettres (sauf « ia », « rh ») et noms
 * de communes retires,
 * pluriel en « s » ramene au singulier. Egaux, ou Jaccard >= 0.8.
 *
 * UNE EXCEPTION, et elle est voulue : deux mots-cles qui nomment chacun une
 * commune, sans commune commune, ne sont PAS equivalents. « taxi troyes » et
 * « taxi reims » sont deux pages locales distinctes : sans elle, la premiere
 * page de commune d'un metier couvrirait toutes les autres. Un mot-cle qui ne
 * nomme AUCUNE commune reste, lui, equivalent a sa variante localisee :
 * « plombier » couvre deja « plombier troyes » sur le site d'un plombier troyen.
 */
export function keywordsAreEquivalent(a: string, b: string, cityNames: readonly string[] = []): boolean {
  return keywordMatcher(cityNames)(a, b)
}

/**
 * keywordsAreEquivalent pour qui compare des milliers de couples.
 *
 * Chaque texte n'est lu qu'une fois. Relire les communes et les mots a chaque
 * couple bloquait le processus — celui qui sert les pages — plus de vingt
 * secondes sur une recherche de mots-cles un peu large (M4).
 */
export function keywordMatcher(cityNames: readonly string[]): (a: string, b: string) => boolean {
  const read = keywordReader(cityNames)
  return (a, b) => {
    const left = read(a)
    const right = read(b)
    if (!left.normalized || !right.normalized) return false
    if (left.normalized === right.normalized) return true
    if (left.cities.length > 0 && right.cities.length > 0 && !left.cities.some(city => right.cities.includes(city))) {
      return false
    }
    if (left.tokens.size === 0 || right.tokens.size === 0) return left.tokens.size === right.tokens.size
    return jaccardIndex(left.tokens, right.tokens) >= KEYWORD_EQUIVALENCE_THRESHOLD
  }
}

/**
 * Le mot-cle tel que la page le portera vraiment : dans sa commune.
 *
 * Un mot-cle sans commune sur un brief de Troyes vise « … troyes » — la fabrique
 * de slug ajoute d'ailleurs la ville a l'adresse. Le comparer nu ferait juger
 * equivalents deux creneaux « plombier » de deux communes differentes.
 */
export function keywordInContext(keyword: string, city: string, cityNames: readonly string[] = []): string {
  const trimmed = (keyword ?? '').trim()
  const town = (city ?? '').trim()
  if (!trimmed || !town) return trimmed

  const named = citiesNamedIn(normalizeForMatch(trimmed), cityPhrases([...cityNames, town]))
  return named.length > 0 ? trimmed : `${trimmed} ${town}`
}

// ─── Une page ecrite a la main : son titre dit ce qu'elle vise ──────────────
//
// L'equivalence compare des MOTS-CLES, et une page ecrite a la main n'en
// declare aucun (focus_keyword vide). Le plan du 02/12 proposait ainsi
// /agence-ia-troyes, /agents-ia-troyes et /automatisation-pme-troyes a cote de
// /automatisation-ia-troyes/ (« Agence IA et automatisation a Troyes | Agents
// IA pour PME »), et /agence-ia-reims a cote de /agence-ia-seo-reims/. Le titre
// est ce qu'une page promet dans la SERP : c'est lui qui dit quel mot-cle elle
// defend deja.

/**
 * La part minimale du titre que le sujet doit occuper.
 *
 * « agence ia » fait 2 des 5 mots utiles de « Agence IA et automatisation a
 * Troyes | Agents IA pour PME » : c'est le sujet de la page. « debouchage » fait
 * 1 des 5 mots de « Plombier Troyes : depannage, debouchage, chauffe-eau » : un
 * service dans une liste, qu'une page a lui peut legitimement porter.
 */
export const TITLE_CLAIM_MIN_SHARE = 1 / 3

/**
 * La page du site dont le TITRE vise deja ce mot-cle, ou null.
 *
 * Trois conditions, toutes necessaires :
 *  - la meme commune : la page nomme une des communes du mot-cle, ou aucun des
 *    deux n'en nomme. Une page de Reims ne couvre pas Troyes, et un guide sans
 *    commune ne couvre pas une page locale ;
 *  - chaque mot du sujet figure dans le titre (communes et marque retirees) ;
 *  - ces mots en font au moins le tiers (TITLE_CLAIM_MIN_SHARE).
 *
 * Ne sont pas candidates : la page d'accueil, dont le titre resume toute
 * l'offre ; une page desindexee ou canonisee ailleurs ; une page qui n'a pas
 * couvert son sujet. Sans titre, l'adresse en tient lieu. Entre plusieurs
 * pages, celle que le sujet occupe le plus.
 */
export function pageClaimingKeyword(input: {
  keyword: string
  inventory: SiteInventory
  cityNames: readonly string[]
  brand?: string
}): InventoryEntry | null {
  return titleClaims(input)(input.keyword)
}

/** pageClaimingKeyword pour qui pose la question de centaines de mots-cles : les titres ne sont lus qu'une fois. */
export function titleClaims(input: {
  inventory: SiteInventory
  cityNames: readonly string[]
  brand?: string
}): (keyword: string, accepts?: (entry: InventoryEntry) => boolean) => InventoryEntry | null {
  const read = keywordReader(input.cityNames)
  const brand = read(input.brand ?? '').tokens
  const claims = input.inventory.entries
    .filter(entry => entry.coversTopic && servesItsOwnUrl(entry) && normalizeInventoryPath(entry.path) !== '/')
    .map(entry => {
      const { cities, tokens } = read((entry.title ?? '').trim() || entry.path)
      return { entry, cities, promised: new Set([...tokens].filter(token => !brand.has(token))) }
    })

  return (keyword, accepts = () => true) => {
    const { cities, tokens: subject } = read(keyword)
    if (subject.size === 0) return null

    let best: { entry: InventoryEntry; share: number } | null = null
    for (const { entry, cities: pageCities, promised } of claims) {
      if (!sameCommunes(cities, pageCities) || ![...subject].every(token => promised.has(token))) continue
      const share = subject.size / promised.size
      if (share >= TITLE_CLAIM_MIN_SHARE && (!best || share > best.share) && accepts(entry)) best = { entry, share }
    }
    return best?.entry ?? null
  }
}

/** Les memes communes, ou aucune des deux cotes. */
function sameCommunes(keywordCities: readonly string[], pageCities: readonly string[]): boolean {
  if (keywordCities.length === 0) return pageCities.length === 0
  return keywordCities.some(city => pageCities.includes(city))
}

// ─── Interne ────────────────────────────────────────────────────────────────

interface KeywordReading {
  normalized: string
  /** Les communes qu'il nomme. */
  cities: readonly string[]
  /** Ses mots thematiques, communes retirees, au singulier. */
  tokens: ReadonlySet<string>
}

/** Ce qu'un texte dit, garde en memoire le temps d'une comparaison d'ensemble. */
function keywordReader(cityNames: readonly string[]): (text: string) => KeywordReading {
  const phrases = cityPhrases(cityNames)
  const known = new Map<string, KeywordReading>()
  return text => {
    let reading = known.get(text)
    if (!reading) {
      const normalized = normalizeForMatch(text)
      reading = { normalized, cities: citiesNamedIn(normalized, phrases), tokens: topicalTokens(normalized, phrases) }
      known.set(text, reading)
    }
    return reading
  }
}

/** Les noms de communes normalises, du plus long au plus court. */
function cityPhrases(cityNames: readonly string[]): string[] {
  const phrases = new Set(cityNames.map(name => normalizeForMatch(name ?? '')).filter(Boolean))
  return [...phrases].sort((a, b) => b.length - a.length)
}

/** Les communes nommees en toutes lettres, sur un texte deja normalise. */
function citiesNamedIn(normalized: string, phrases: readonly string[]): string[] {
  const haystack = ` ${normalized} `
  return phrases.filter(phrase => haystack.includes(` ${phrase} `))
}

/** Le sac de mots qui porte le SUJET : sans communes, sans mots vides, au singulier. */
function topicalTokens(normalized: string, phrases: readonly string[]): Set<string> {
  let text = ` ${normalized} `
  for (const phrase of phrases) {
    const needle = ` ${phrase} `
    while (text.includes(needle)) text = text.replace(needle, ' ')
  }
  return new Set(contentTokens(text).map(singular))
}

function singular(token: string): string {
  return token.length > 3 && token.endsWith('s') ? token.slice(0, -1) : token
}
