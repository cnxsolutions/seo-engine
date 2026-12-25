// ─────────────────────────────────────────────────────────────────────────────
// Why a page is not online, in words (U4, docs/cadrage-ux.md UX-R4)
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────
//
// The control before publication writes its reasons for the model that corrects
// the page: « LENGTH_BELOW_TARGET: 1187 mots mesures… ». The operator reads
// them here, and nowhere else are they turned into sentences. Each code that can
// hold a page has its own (refusal.test.ts); one that would come without is
// still said, in general terms, with what was recorded beside it.

import type { RefusalKind } from '@/lib/types'

export type RefusalCause =
  /** The site already has a page on it: writing it again would end the same way. */
  | 'taken'
  /** Its address belongs to a page the tool did not write. */
  | 'occupied'
  /** Its address sends visitors elsewhere. */
  | 'redirected'
  /** The site refused the tool. */
  | 'credentials'
  /** The text itself was not good enough. */
  | 'quality'
  /** Nothing was judged: the writing stopped on the way. */
  | 'breakdown'

export interface RefusalReason {
  text: string
  /** The page of the site it was compared to, as recorded: an address or a path. */
  page: string | null
}

export interface Refusal {
  cause: RefusalCause
  /** The worst first, never empty. */
  reasons: RefusalReason[]
  /** How many times the tool wrote it before giving up, when it says so. */
  attempts: number | null
  /** What was recorded, word for word; null when nothing was. */
  recorded: string | null
}

// ─── What the control says ───────────────────────────────────────────────────

const TAKEN: Readonly<Record<string, string>> = {
  DUPLICATE_EXACT: 'son texte est le même que celui d’une page du site',
  DUPLICATE_NEAR: 'son texte est trop proche de celui d’une page du site',
  TITLE_NEAR_DUPLICATE: 'son titre est presque le même que celui d’une page du site',
  META_NEAR_DUPLICATE: 'sa description est presque la même que celle d’une page du site',
  SLUG_COLLISION: 'une page du site a déjà cette adresse',
  CANNIBALIZATION: 'une page du site répond déjà à cette recherche',
}

const structuredData = 'les informations destinées à Google sont mal formées'

const QUALITY: Readonly<Record<string, string>> = {
  LENGTH_BELOW_TARGET: 'le texte est trop court',
  WORD_COUNT_TOO_LOW: 'le texte est trop court',
  EMPTY_CONTENT: 'la page est vide',
  MISSING_H1: 'la page n’a pas de titre principal',
  PARAGRAPH_COUNT_TOO_LOW: 'la page a trop peu de paragraphes',
  HEADING_COUNT_TOO_LOW: 'la page a trop peu de sous-titres',
  MISSING_H2: 'la page n’a pas de sous-titre',
  H2_COUNT: 'la page n’a pas assez de sous-titres',
  HEADING_HIERARCHY: 'les sous-titres ne se suivent pas dans l’ordre',
  TITLE_MISSING: 'il manque le titre affiché dans Google',
  TITLE_LENGTH: 'le titre affiché dans Google n’a pas la bonne longueur',
  TITLE_KEYWORD: 'le titre ne reprend pas la recherche visée',
  GENERATOR_TITLE: 'le titre affiché dans Google n’est pas utilisable',
  META_LENGTH: 'la description affichée dans Google n’a pas la bonne longueur',
  GENERATOR_METADESCRIPTION: 'la description affichée dans Google n’est pas utilisable',
  H1_KEYWORD: 'le titre principal ne reprend pas la recherche visée',
  INTRO_KEYWORD: 'le début de la page ne reprend pas la recherche visée',
  KEYWORD_NOT_FOUND: 'la page ne contient pas la recherche visée',
  KEYWORD_STUFFING: 'la recherche visée revient trop souvent dans le texte',
  RAW_KEYWORD: 'la recherche visée est recopiée telle quelle, sans être accordée à la phrase',
  INTERNAL_LINKS: 'la page ne renvoie pas vers les autres pages du site',
  EMPTY_LINK: 'un lien de la page ne mène nulle part',
  SOURCES: 'la page ne cite aucune source officielle',
  IMAGE_ALT: 'une image n’a pas de description',
  SLUG_FORMAT: 'l’adresse de la page est mal formée',
  PLACEHOLDER: 'il reste un texte provisoire dans la page',
  DUPLICATE_PARAGRAPH: 'un paragraphe est répété',
  REPEATED_LABEL: 'la même formule revient trop souvent',
  SELF_REFERENCE: 'la page parle d’elle-même au lieu de répondre',
  FAKE_QUESTION: 'une question n’en est pas une',
  DIRECT_ANSWER: 'la page ne répond pas dès les premières lignes',
  QUESTION_HEADINGS: 'aucun sous-titre ne reprend une question que les gens posent',
  QUESTION_COVERAGE_LOW: 'trop de questions posées sur Google restent sans réponse',
  FAQ_MINIMUM: 'la page n’a pas assez de questions fréquentes',
  FAQ_SCHEMA_MISMATCH: 'les questions fréquentes affichées et celles envoyées à Google ne sont pas les mêmes',
  ENTITY_CITY: 'la ville n’est pas assez présente dans le texte',
  ENTITY_BUSINESS: 'le nom de l’entreprise n’est pas dans la page',
  REQUIRED_ENTITIES: 'le texte ne parle pas de tout ce que le plan demandait',
  SCANNABLE: 'la page n’a ni liste ni tableau',
  INVENTED_NAP: 'la page donne un téléphone ou une adresse que l’outil ne connaît pas',
  INVALID_JSON_LD: structuredData,
}

/** The codes of the control the operator has a sentence for; every JSON_LD_… says the same. */
export const knownRefusal = (code: string): boolean => code in TAKEN || code in QUALITY || code.startsWith('JSON_LD_')

// ─── What stops the writing ──────────────────────────────────────────────────

const BREAKDOWNS: ReadonlyArray<{ found: RegExp; cause: RefusalCause; text: string }> = [
  { found: /deja occupee|déjà occupée/i, cause: 'occupied', text: 'une page du site a déjà cette adresse' },
  { found: /source de redirection|redirige/i, cause: 'redirected', text: 'cette adresse renvoie déjà les visiteurs vers une autre page' },
  { found: /jeton d.acc[eè]s|identifiants|unauthorized|\b401\b|\b403\b/i, cause: 'credentials', text: 'le site a refusé les identifiants de l’outil' },
  { found: /no credits|insufficient_quota|exceeded your current quota|credit balance/i, cause: 'breakdown', text: 'le crédit du service qui écrit les pages était épuisé' },
  { found: /tronqu[eé]e/i, cause: 'breakdown', text: 'le texte était trop long pour être écrit en une fois' },
  { found: /reponse ia invalide|réponse ia invalide|JSON malform/i, cause: 'breakdown', text: 'le service qui écrit les pages a rendu un texte illisible' },
  { found: /timeout|timed out|délai|\b50[234]\b|ECONN|fetch failed|overloaded/i, cause: 'breakdown', text: 'le service qui écrit les pages n’a pas répondu à temps' },
]

const CAUSE_OF_KIND: Readonly<Record<RefusalKind, { cause: RefusalCause; text: string }>> = {
  duplicat: { cause: 'taken', text: 'une page du site est trop proche' },
  occupe: { cause: 'occupied', text: 'une page du site a déjà cette adresse' },
  redirection: { cause: 'redirected', text: 'cette adresse renvoie déjà les visiteurs vers une autre page' },
  identifiants: { cause: 'credentials', text: 'le site a refusé les identifiants de l’outil' },
}

const HEADER = /^\s*(?:Rejet[eé] par le pipeline\s*:\s*)?(?:Refus[eé]e après (\d+) tentatives?\s*:\s*)?/i
const FINDING = /^([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*):\s*([\s\S]*)$/
/** The page a finding names: a whole address, or a path of the site. */
const PAGE = /(https?:\/\/[^\s,;)|]+|(?<=\s)\/[a-z0-9][^\s,;)|]*)/i

const pageIn = (text: string): string | null => PAGE.exec(` ${text}`)?.[1]?.replace(/[.:]+$/, '') ?? null

/** Reads what was recorded when the page stopped. A refusal the engine named wins over what its message lets guess. */
export function readRefusal(message: string | null, kind: RefusalKind | null): Refusal {
  const recorded = message?.trim() || null
  const header = HEADER.exec(recorded ?? '')
  const attempts = header?.[1] ? Number(header[1]) : null
  const parts = (recorded ?? '').slice(header?.[0].length ?? 0).split(' | ').map((part) => part.trim()).filter(Boolean)
  const findings = parts.flatMap((part) => {
    const [, code, detail] = FINDING.exec(part) ?? []
    return code && detail !== undefined ? [{ code, detail }] : []
  })
  const rest = { attempts, recorded }

  const taken = findings.filter(({ code }) => code in TAKEN)
  if (taken.length > 0) {
    const reasons = taken.map(({ code, detail }) => ({ text: TAKEN[code], page: pageIn(detail) }))
    return { cause: 'taken', reasons: once([...reasons, ...others(findings)]), ...rest }
  }
  if (findings.length > 0 && !kind) return { cause: 'quality', reasons: once(others(findings)), ...rest }

  const stopped = recorded ? BREAKDOWNS.find(({ found }) => found.test(recorded)) : undefined
  const named = kind ? CAUSE_OF_KIND[kind] : stopped
  if (named) return { cause: named.cause, reasons: [{ text: named.text, page: named.cause === 'breakdown' ? null : pageIn(recorded ?? '') }], ...rest }
  return { cause: 'breakdown', reasons: [{ text: 'l’écriture s’est arrêtée sur une erreur que l’outil ne sait pas expliquer', page: null }], ...rest }
}

const others = (findings: ReadonlyArray<{ code: string }>): RefusalReason[] =>
  findings.filter(({ code }) => !(code in TAKEN)).map(({ code }) => ({
    text: QUALITY[code] ?? (code.startsWith('JSON_LD_') ? structuredData : 'la page ne passe pas un des contrôles'),
    page: null,
  }))

/** Two controls may say the same thing: the length is measured twice. */
function once(reasons: readonly RefusalReason[]): RefusalReason[] {
  return reasons.filter(({ text, page }, index) => reasons.findIndex((other) => other.text === text && other.page === page) === index)
}

/** « https://exemple.fr/devis/ » → « /devis », to be read in a sentence. */
export function shortPage(page: string): string {
  try {
    const { pathname } = new URL(page)
    return decodeURI(pathname).replace(/(.)\/$/, '$1')
  } catch {
    return page.replace(/(.)\/$/, '$1')
  }
}

/** The sentence of the list: the worst reason, and the page it was compared to. */
export function refusalSentence({ cause, reasons: [{ text, page }] }: Refusal): string {
  const what = cause === 'breakdown' ? 'Pas écrite' : cause === 'taken' || cause === 'quality' ? 'Refusée au contrôle' : 'Non publiée'
  return `${what} : ${text}${page ? ` (${shortPage(page)})` : ''}.`
}
