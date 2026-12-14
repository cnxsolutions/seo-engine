// ─────────────────────────────────────────────────────────────────────────────
// Sujet de remplacement (L13)
// SEO Engine - Planning
// Un sujet deja pris sur le site cede son creneau a une requete encore libre
// ─────────────────────────────────────────────────────────────────────────────
//
// DEMANDE DU PROPRIETAIRE, 2026-12-11 : « rejeté ne veut pas dire jeter à la
// poubelle, il faut livrer une page ». Une page refusee parce que son SUJET est
// deja couvert (meme requete, titre ou description quasi identiques, adresse
// occupee) ne se corrige pas en la reecrivant : chaque reecriture garde le
// meme mot-cle et retombe sur la meme page existante. Le creneau change donc de
// sujet, pour une requete que le site ne couvre pas encore.
//
// D'ou viennent les requetes, dans cet ordre — toutes deja lues, aucune
// recherche payante pour choisir :
//   1. Search Console : la demande mesuree qu'aucune page ne sert ;
//   2. la fiche de recherche de la page refusee : recherches associees, puis
//      suggestions Google et Bing sur son mot-cle ;
//   3. les suggestions lues pour le plan du cycle ;
//   4. les questions « Autres questions posées » de la fiche.
//
// Chaque requete passe les gardes du plan (distinct-angle.ts) AVANT qu'un brief
// soit paye : aucune page du site ni aucun creneau du cycle ne la vise deja, et
// elle ne reprend pas la moitie des mots du titre de la page qui a bloque.
//
// PURETE. Ce module ne lit rien et n'appelle rien : le service
// (replacement.ts) lui donne l'inventaire, les gardes et les sources.

import { queryTokens } from '@/lib/google/query-match'
import { reasonCode } from '@/lib/pipeline/regeneration'
import type { QuerySuggestions } from '@/lib/serp/suggest'
import { normalizeInventoryPath, servesItsOwnUrl, type InventoryEntry, type SiteInventory } from '@/src/core/domain/existing/inventory'
import {
  avoidedPageClaiming,
  cannibalizationReasons,
  keywordInContext,
  keywordsAreEquivalent,
  pageClaimingKeyword,
  topicalShareIn,
  type AvoidedPage,
  type KeywordGuard,
} from './distinct-angle'

// ─── Quand un sujet est pris ────────────────────────────────────────────────

/** Les refus qui disent que le SUJET est pris, et pas que la page est mal ecrite. */
export const SUBJECT_TAKEN_CODES: ReadonlySet<string> = new Set([
  'CANNIBALIZATION',
  'TITLE_NEAR_DUPLICATE',
  'META_NEAR_DUPLICATE',
  'SLUG_COLLISION',
])

/**
 * Combien de fois un creneau change de sujet avant d'attendre un humain.
 *
 * Decision du proprietaire, 2026-12-11 : deux. Sans plafond, un theme sature
 * paierait brief, recherche et generation en boucle, quinze minutes apres
 * quinze minutes.
 */
export const MAX_SUBJECT_REPLACEMENTS = 2

/** Les requetes candidates rendues au service, qui paie au plus un brief par candidate essayee. */
export const MAX_REPLACEMENT_CANDIDATES = 3

/**
 * Au-dela de cette part de ses mots deja presents dans le titre de la page qui
 * a bloque, une requete redonnerait le meme titre. « leads artisans btp »
 * contre « Génération de leads pour artisans » : 2 mots sur 3, ecartee ;
 * « trouver des chantiers artisan » : 1 sur 3, gardee.
 */
export const BLOCKING_PAGE_MAX_SHARE = 0.5

/** Ce que le creneau a appris de son refus : le mot-cle, ce qui l'a bloque, et ce qui a ete lu. */
export interface TakenSubject {
  keyword: string
  /** Parmi SUBJECT_TAKEN_CODES. */
  codes: string[]
  /** Les adresses des pages du site qui le couvrent, telles que le refus les nomme. */
  pages: string[]
  /** La fiche de recherche de la page refusee ; absente d'un refus avant redaction. */
  research?: {
    relatedSearches: readonly string[]
    suggestions: readonly string[]
    questions: readonly string[]
  }
}

/**
 * Les codes de refus qui disent « sujet pris ».
 *
 * Les motifs sont `CODE: message` (formatBlockingReasons) ; le premier peut
 * porter le prefixe « Refusée après N tentatives : » (withAttemptCount).
 */
export function subjectTakenCodes(reasons: readonly string[]): string[] {
  const codes = reasons
    .map(reason => reasonCode(reason.replace(/^Refusée après \d+ tentatives? : /, '')))
    .filter(code => SUBJECT_TAKEN_CODES.has(code))
  return [...new Set(codes)]
}

const CODE_LABELS: Readonly<Record<string, string>> = {
  CANNIBALIZATION: 'même requête',
  TITLE_NEAR_DUPLICATE: 'titre quasi identique',
  META_NEAR_DUPLICATE: 'description quasi identique',
  SLUG_COLLISION: 'adresse occupée',
}

/** Pourquoi le sujet est abandonne, en clair : ce qu'ecrit le creneau et ce que lit l'operateur. */
export function takenSubjectReason(taken: TakenSubject): string {
  const labels = taken.codes.map(code => CODE_LABELS[code] ?? code).join(', ')
  const where = taken.pages.length > 0 ? `couvert par ${taken.pages.join(', ')}` : 'couvert sur le site'
  return `« ${taken.keyword} » est déjà ${where}${labels ? ` (${labels})` : ''}.`
}

/** Le debut de la note laissee sur le creneau : l'ecran la lit comme un changement, pas comme une panne. */
export const SUBJECT_REPLACED_NOTE_PREFIX = 'Sujet remplacé'

export function subjectReplacedNote(taken: TakenSubject, keyword: string): string {
  return `${SUBJECT_REPLACED_NOTE_PREFIX} : ${takenSubjectReason(taken)} Nouvelle requête : « ${keyword} ».`
}

// ─── Avant de rediger ───────────────────────────────────────────────────────

/**
 * Le sujet du brief est-il deja pris sur le site, AVANT de payer la page ?
 *
 * Le plan a verifie son sujet contre le site du jour ou il a ete ecrit. Depuis,
 * des pages sont parues — souvent celles du meme cycle — et le refus d'un sujet
 * deja couvert coute trois generations (11/12, 3 min 41 s). Les deux gardes du
 * plan, rejouees sur l'inventaire du moment : une page qui declare un mot-cle
 * equivalent, ou dont le TITRE vise deja ce mot-cle.
 *
 * Ni Search Console ni les autres creneaux du cycle : le plan les a deja
 * departages, et ce controle ne doit rien couter d'autre qu'une lecture.
 */
export function takenBeforeWriting(input: {
  keyword: string
  city: string
  cityNames: readonly string[]
  inventory: SiteInventory
  /** La generation du creneau lui-meme, qui n'est jamais sa propre rivale. */
  ownGenerationId?: string | null
  brand?: string
}): TakenSubject | null {
  const { cityNames } = input
  const keyword = keywordInContext(input.keyword, input.city, cityNames)
  if (!keyword) return null

  const rivals = input.inventory.entries.filter(entry =>
    entry.coversTopic
    && servesItsOwnUrl(entry)
    && !(input.ownGenerationId && entry.generationId === input.ownGenerationId))

  const sameQuery = rivals.find(entry =>
    Boolean(entry.focusKeyword) && keywordsAreEquivalent(keyword, entry.focusKeyword ?? '', cityNames))
  const rival = sameQuery
    ?? pageClaimingKeyword({ keyword, inventory: { ...input.inventory, entries: rivals }, cityNames, brand: input.brand })

  return rival ? { keyword: input.keyword, codes: ['CANNIBALIZATION'], pages: [rival.path] } : null
}

// ─── La page a ne pas concurrencer ──────────────────────────────────────────

/** Les entrees de l'inventaire qui ont bloque, dans l'ordre du refus. */
function blockingEntries(taken: TakenSubject, inventory: SiteInventory): InventoryEntry[] {
  const entries: InventoryEntry[] = []
  for (const page of taken.pages) {
    const path = normalizeInventoryPath(page)
    const entry = inventory.entries.find(candidate => normalizeInventoryPath(candidate.path) === path)
    if (entry && !entries.includes(entry)) entries.push(entry)
  }
  return entries
}

/**
 * La premiere page qui a bloque, relue comme page a ne pas concurrencer : le
 * brief de remplacement la nomme au modele, comme un angle distinct du plan.
 * Null quand l'inventaire ne la connait pas.
 */
export function blockingAvoidedPage(taken: TakenSubject, inventory: SiteInventory): AvoidedPage | null {
  const [entry] = blockingEntries(taken, inventory)
  return entry ? avoidedPageClaiming(entry, taken.keyword) : null
}

// ─── Les requetes candidates ────────────────────────────────────────────────

export type CandidateSource = 'search-console' | 'recherche' | 'suggestions' | 'questions'

export interface ReplacementCandidate {
  keyword: string
  source: CandidateSource
}

export interface ReplacementSources {
  /** Search Console : demande mesuree sans page, la plus vue d'abord. */
  emergingQueries: readonly string[]
  /** Les suggestions Google et Bing lues pour le plan du cycle. */
  planSuggestions: readonly QuerySuggestions[]
}

export interface ReplacementCandidatesInput {
  taken: TakenSubject
  /** Les sujets deja abandonnes par ce creneau : aucun ne revient. */
  tried: readonly string[]
  sources: ReplacementSources
  /** Les mots du metier (businessWordsOf) : une requete qui n'en porte aucun est le sujet de quelqu'un d'autre. */
  businessWords: ReadonlySet<string>
  /** La commune du creneau ; vide sur une campagne nationale. */
  city: string
  cityNames: readonly string[]
  inventory: SiteInventory
  /** Les mots-cles du site, de Search Console et du cycle (keywordGuardsOf). */
  guards: readonly KeywordGuard[]
  /** La page qui a bloque (blockingAvoidedPage). */
  avoid: AvoidedPage | null
  brand?: string
  limit?: number
}

/** Bornes d'une requete qui fait un sujet de page : ni un mot seul, ni une phrase. */
const MIN_TOKENS = 2
const MAX_TOKENS = 8

/**
 * Les requetes que le site ne couvre pas encore, dans l'ordre ou les essayer.
 *
 * Vide quand aucune ne passe : le creneau reste alors refuse, avec son motif,
 * et c'est a un humain de trancher.
 */
export function replacementCandidates(input: ReplacementCandidatesInput): ReplacementCandidate[] {
  const { taken, sources, cityNames } = input
  const limit = input.limit ?? MAX_REPLACEMENT_CANDIDATES
  if (input.businessWords.size === 0 || limit <= 0) return []

  const research = taken.research
  const ordered: ReplacementCandidate[] = [
    ...sources.emergingQueries.map(keyword => ({ keyword, source: 'search-console' as const })),
    ...(research?.relatedSearches ?? []).map(keyword => ({ keyword, source: 'recherche' as const })),
    ...(research?.suggestions ?? []).map(keyword => ({ keyword, source: 'recherche' as const })),
    ...sources.planSuggestions.flatMap(entry => [...entry.google, ...entry.bing])
      .map(keyword => ({ keyword, source: 'suggestions' as const })),
    ...(research?.questions ?? []).map(keyword => ({ keyword, source: 'questions' as const })),
  ]

  const blockingTitles = blockingEntries(taken, input.inventory)
    .map(entry => (entry.title ?? '').trim() || entry.path)
  const abandoned = [taken.keyword, ...input.tried]
  const kept: ReplacementCandidate[] = []

  for (const candidate of ordered) {
    const keyword = asKeyword(candidate.keyword)
    if (!keyword) continue

    const tokens = queryTokens(keyword)
    if (tokens.length < MIN_TOKENS || tokens.length > MAX_TOKENS) continue
    if (!tokens.some(token => input.businessWords.has(token))) continue

    const seen = [...abandoned, ...kept.map(entry => entry.keyword)]
    if (seen.some(other => keywordsAreEquivalent(keyword, other, cityNames))) continue

    if (blockingTitles.some(title => topicalShareIn(keyword, title, cityNames) > BLOCKING_PAGE_MAX_SHARE)) continue

    const conflict = cannibalizationReasons({
      keyword: keywordInContext(keyword, input.city, cityNames),
      avoid: input.avoid,
      guards: input.guards,
      cityNames,
      inventory: input.inventory,
      brand: input.brand,
    })
    if (conflict) continue

    kept.push({ keyword, source: candidate.source })
    if (kept.length >= limit) break
  }

  return kept
}

/** Une requete telle qu'une page la vise : sans point d'interrogation, sans blanc superflu. */
function asKeyword(raw: string): string {
  return (raw ?? '').replace(/\s*\?+\s*$/, '').replace(/\s+/g, ' ').trim()
}
