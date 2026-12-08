// ─────────────────────────────────────────────────────────────────────────────
// Le vocabulaire du top (SERP-3 ; docs/cadrage.md § 3.10)
// SEO Engine - Les termes que les pages les mieux classées emploient toutes.
// ─────────────────────────────────────────────────────────────────────────────
//
// La pratique des « mots-clés recommandés » de Semrush (SEO Writing Assistant) :
// un terme d'un à trois mots présent dans le texte principal d'au moins 3 des 5
// premiers concurrents fait partie de ce que le sujet appelle. Les mots vides,
// les villes et les marques n'en sont pas : ils sont communs aux pages sans rien
// dire du sujet.
//
// Domaine pur : les textes arrivent déjà extraits (texte principal, sans menus
// ni pied de page) et ne sont jamais rangés en base.

import { FRENCH_STOPWORDS, normalizeForMatch, stripAccents } from '../text/text-utils'

/** Un terme compte quand au moins ce nombre de concurrents l'emploient. */
export const VOCABULARY_MIN_PAGES = 3

/** Termes d'un à trois mots. */
export const VOCABULARY_MAX_WORDS = 3

/** Sous ce nombre de mots, un texte n'est pas une page lue (blocage, page vide). */
const MIN_TEXT_WORDS = 80

/**
 * Un mot écrit avec une majuscule au moins dans cette part de ses emplois hors
 * début de phrase est un nom propre : marque, personne, autre ville.
 */
const PROPER_NOUN_RATIO = 0.6

/**
 * Mots que toutes les pages emploient sans rien dire du sujet, en plus des mots
 * vides : verbes et adverbes passe-partout, restes de bandeau cookies et de
 * gabarit que la découpe du texte principal laisse parfois passer.
 */
const GENERIC_WORDS: ReadonlySet<string> = new Set([
  'avez', 'avons', 'fait', 'faire', 'font', 'bien', 'egalement', 'notamment', 'toujours', 'souvent', 'selon',
  'depuis', 'vers', 'beaucoup', 'plusieurs', 'certains', 'certaines', 'tel', 'telle', 'tels', 'telles', 'voici',
  'voila', 'oui', 'non', 'fois', 'peuvent', 'pouvez', 'pouvons', 'devez', 'doivent', 'permet', 'permettent',
  'cependant', 'toutefois', 'enfin', 'puis', 'chose', 'choses', 'mieux', 'vraiment', 'simplement', 'ensuite',
  'contact', 'contactez', 'contacter', 'cookie', 'cookies', 'confidentialite', 'legales', 'newsletter', 'copyright',
  'reserves', 'menu', 'accueil', 'panier', 'connexion', 'inscription', 'partager', 'commentaire', 'commentaires',
  'cliquez', 'cliquer', 'lire', 'article', 'articles', 'suivant', 'precedent',
  'grace', 'ensemble', 'besoin', 'besoins', 'directement', 'facilement', 'rapidement', 'partout', 'nombreux',
  'nombreuses', 'differents', 'differentes', 'possible', 'exemple', 'savoir', 'propos',
])

/**
 * Un impératif ou une deuxième personne du pluriel (« téléchargez »,
 * « bénéficiez ») est la voix de la page, pas un terme du sujet : le marketing
 * des applications de VTC remplissait le vocabulaire de « taxi Troyes » (recette
 * du 08/12/2026). Presque aucun nom français ne finit ainsi (« nez », « rez »
 * sont trop courts pour compter).
 */
const VERB_ENDING = /ez$/

/** Ponctuation qui ferme une phrase : le mot suivant porte une majuscule de début. */
const SENTENCE_BREAK = /[.!?…:;\n]/
/** Ce qui coupe un terme sans fermer la phrase. */
const SOFT_BREAK = /[,()"«»“”/|–—•·\d]/u

interface Token {
  key: string
  /** Position dans le texte d'origine, pour rendre le terme tel qu'il est écrit. */
  start: number
  end: number
  /** Écrit avec une majuscule initiale. */
  capitalized: boolean
  /** Premier mot d'une phrase : sa majuscule ne dit rien. */
  sentenceStart: boolean
  /** Les termes ne franchissent jamais une coupure. */
  segment: number
}

export interface VocabularyExclusions {
  /** Communes et département : jamais dans le vocabulaire. */
  places: readonly string[]
  /**
   * Nom du client : sa marque n'est pas un terme du sujet. Mot par mot — un
   * terme qui n'en reprend qu'une partie (« dupont reste ouvert ») la porte
   * aussi —, sauf un mot que la requête emploie : celui-là est le sujet.
   */
  brands: readonly string[]
  /** La requête de la page : un terme fait de ses seuls mots n'apporte rien. */
  query: string
}

interface TermStats {
  pages: number
  total: number
  words: number
  forms: Map<string, number>
}

/**
 * Les termes employés par au moins VOCABULARY_MIN_PAGES des textes, les plus
 * partagés d'abord, au plus `limit`. Moins de VOCABULARY_MIN_PAGES textes lus :
 * aucun (rien de significatif à mesurer).
 */
export function topVocabulary(texts: readonly string[], exclusions: VocabularyExclusions, limit: number): string[] {
  const documents = texts
    .map((text) => ({ text, tokens: tokenize(text) }))
    .filter((document) => document.tokens.length >= MIN_TEXT_WORDS)
  if (documents.length < VOCABULARY_MIN_PAGES) return []

  const queryWords = wordsOf([exclusions.query])
  const excludedWords = new Set([
    ...wordsOf(exclusions.places),
    ...[...wordsOf(exclusions.brands)].filter((word) => !queryWords.has(word)),
  ])
  const proper = properNouns(documents.map((document) => document.tokens))

  const stats = new Map<string, TermStats>()
  for (const { text, tokens } of documents) {
    const seenHere = new Set<string>()
    for (const term of termsOf(tokens)) {
      const entry = stats.get(term.key) ?? { pages: 0, total: 0, words: term.words, forms: new Map() }
      entry.total += 1
      if (!seenHere.has(term.key)) {
        entry.pages += 1
        seenHere.add(term.key)
      }
      const form = surfaceOf(text, term.first, term.last)
      entry.forms.set(form, (entry.forms.get(form) ?? 0) + 1)
      stats.set(term.key, entry)
    }
  }

  const ranked = [...stats.entries()]
    .filter(([key, entry]) => {
      if (entry.pages < VOCABULARY_MIN_PAGES) return false
      const words = key.split(' ')
      if (words.some((word) => excludedWords.has(word) || proper.has(word))) return false
      return !words.every((word) => queryWords.has(word) || !isContentWord(word))
    })
    .sort(([keyA, a], [keyB, b]) =>
      b.pages - a.pages || b.words - a.words || b.total - a.total || keyA.localeCompare(keyB)
    )

  // Un terme contenu dans un terme plus long déjà retenu, sur autant de pages,
  // ne dit rien de plus : « gratuit » derrière « devis gratuit ».
  const kept: Array<{ key: string; pages: number; form: string }> = []
  for (const [key, entry] of ranked) {
    const subsumed = kept.some((longer) => longer.pages === entry.pages && ` ${longer.key} `.includes(` ${key} `))
    if (subsumed) continue
    kept.push({ key, pages: entry.pages, form: mostFrequent(entry.forms) })
    if (kept.length >= limit) break
  }

  return kept.map((term) => term.form)
}

// ─── Découpe ─────────────────────────────────────────────────────────────────

const WORD_OR_BREAK = /[\p{L}]+|[.!?…:;\n,()"«»“”/|–—•·]|\d+/gu

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  let sentenceStart = true
  let segment = 0

  for (const match of (text ?? '').matchAll(WORD_OR_BREAK)) {
    const raw = match[0]
    if (SENTENCE_BREAK.test(raw)) {
      sentenceStart = true
      segment++
      continue
    }
    if (SOFT_BREAK.test(raw)) {
      segment++
      continue
    }

    const lower = raw.toLowerCase()
    // Une lettre seule est une élision (« d' », « l' ») ou « à » : elle reste
    // dans le texte rendu, pas dans les termes.
    if (lower.length < 2) continue

    tokens.push({
      key: stripAccents(lower),
      start: match.index ?? 0,
      end: (match.index ?? 0) + raw.length,
      capitalized: raw[0] !== lower[0],
      sentenceStart,
      segment,
    })
    sentenceStart = false
  }

  return tokens
}

function termsOf(tokens: readonly Token[]): Array<{ key: string; words: number; first: Token; last: Token }> {
  const terms: Array<{ key: string; words: number; first: Token; last: Token }> = []

  for (let i = 0; i < tokens.length; i++) {
    if (!isContentWord(tokens[i].key)) continue
    for (let size = 1; size <= VOCABULARY_MAX_WORDS && i + size <= tokens.length; size++) {
      const slice = tokens.slice(i, i + size)
      if (slice.some((token) => token.segment !== tokens[i].segment)) break
      const last = slice[slice.length - 1]
      if (!isContentWord(last.key)) continue
      terms.push({ key: slice.map((token) => token.key).join(' '), words: size, first: tokens[i], last })
    }
  }

  return terms
}

function isContentWord(key: string): boolean {
  return key.length > 2 && !FRENCH_STOPWORDS.has(key) && !GENERIC_WORDS.has(key) && !VERB_ENDING.test(key)
}

/**
 * Mots écrits avec une majuscule dans la plupart de leurs emplois hors début de
 * phrase, sur l'ensemble des textes : « Google », « Leroy Merlin », « Reims ».
 */
function properNouns(documents: readonly Token[][]): Set<string> {
  const counts = new Map<string, { capitalized: number; total: number }>()
  for (const token of documents.flat()) {
    if (token.sentenceStart) continue
    const entry = counts.get(token.key) ?? { capitalized: 0, total: 0 }
    entry.total += 1
    if (token.capitalized) entry.capitalized += 1
    counts.set(token.key, entry)
  }
  return new Set(
    [...counts.entries()]
      .filter(([, entry]) => entry.total >= 2 && entry.capitalized / entry.total >= PROPER_NOUN_RATIO)
      .map(([key]) => key)
  )
}

/**
 * Le terme tel que les pages l'écrivent, accents, apostrophes et traits d'union
 * compris (« fuite d'eau », pas « fuite eau ») : le rédacteur doit pouvoir
 * l'employer sans le récrire. La majuscule d'un début de phrase est retirée,
 * pas celle d'un sigle.
 */
function surfaceOf(text: string, first: Token, last: Token): string {
  const raw = text.slice(first.start, last.end).replace(/\s+/g, ' ').trim()
  const firstWord = text.slice(first.start, first.end)
  const isAcronym = firstWord.length >= 2 && firstWord === firstWord.toUpperCase()
  return first.sentenceStart && first.capitalized && !isAcronym ? raw[0].toLowerCase() + raw.slice(1) : raw
}

function mostFrequent(forms: ReadonlyMap<string, number>): string {
  let best = ''
  let bestCount = -1
  for (const [form, count] of forms) {
    if (count > bestCount || (count === bestCount && form < best)) {
      best = form
      bestCount = count
    }
  }
  return best
}

function wordsOf(phrases: readonly string[]): Set<string> {
  return new Set(
    phrases.flatMap((phrase) => normalizeForMatch(phrase).split(' ')).filter((word) => word.length > 2)
  )
}
