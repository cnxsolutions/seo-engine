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
// D'ou vient le nouveau sujet : de la file des sujets valides de la campagne,
// comme tout sujet du calendrier (PLAN-6, subject-queue.ts). File vide, le
// creneau est saute : aucun sujet ne s'invente.
//
// PURETE. Ce module ne lit rien et n'appelle rien : le service
// (replacement.ts) lui donne l'inventaire.

import { reasonCode } from '@/lib/pipeline/regeneration'
import { servesItsOwnUrl, type SiteInventory } from '@/src/core/domain/existing/inventory'
import { keywordInContext, keywordsAreEquivalent, pageClaimingKeyword } from './distinct-angle'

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

/** Ce que le creneau a appris de son refus : le mot-cle et ce qui l'a bloque. */
export interface TakenSubject {
  keyword: string
  /** Parmi SUBJECT_TAKEN_CODES. */
  codes: string[]
  /** Les adresses des pages du site qui le couvrent, telles que le refus les nomme. */
  pages: string[]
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
