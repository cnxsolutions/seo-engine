// ─────────────────────────────────────────────────────────────────────────────
// Les mots de l'écran pour la recherche et la couverture d'une page (SERP-7)
// ─────────────────────────────────────────────────────────────────────────────
//
// Un code du domaine n'atteint jamais l'écran : il devient une phrase ici, et
// nulle part ailleurs. `Record<MissingCause, …>` plutôt qu'un index par chaîne :
// une cause ajoutée au domaine empêche ce fichier de compiler, au lieu d'afficher
// `undefined` à la place du motif.
//
// Pur et sans dépendance serveur : les lignes de la publication, composants
// client, l'importent.

import { COVERAGE_RULES, coverageBounds, type CheckedQuestion, type MissingCause } from '@/src/core/domain/serp/coverage'
import type { SearchEngine } from '@/src/core/domain/serp/research'

export const ENGINE_NAMES: Record<SearchEngine, string> = { google: 'Google', bing: 'Bing' }

const MISSING_CAUSE_LABELS: Record<MissingCause, string> = {
  'not-declared': 'aucun titre de la page ne la reprend',
  'heading-not-found': 'le titre annoncé n’est pas dans la page',
  'no-shared-word': 'le titre annoncé ne parle pas de la question',
  'section-too-short': `la section qui suit son titre fait moins de ${COVERAGE_RULES.minSectionWords} mots`,
}

interface CoverageFigures {
  total: number
  covered: number
  skipped: number
  applies: boolean
  meetsThreshold: boolean
}

/** « 5 questions sur 6 traitées », « 1 question sur 3 traitée ». */
export function coverageHeadline({ total, covered }: Pick<CoverageFigures, 'total' | 'covered'>): string {
  return covered > 1
    ? `${covered} questions sur ${total} traitées`
    : `${covered} question sur ${total} traitée`
}

/** Le ton du badge : jamais la couleur seule, le texte dit déjà le chiffre. */
export type CoverageTone = 'success' | 'warning' | 'muted'

export function coverageTone(figures: CoverageFigures): CoverageTone {
  if (!figures.applies) return 'muted'
  return figures.meetsThreshold ? 'success' : 'warning'
}

/** Ce que le chiffre veut dire au regard de la règle, en une phrase. */
export function coverageVerdict(figures: CoverageFigures): string {
  if (!figures.applies) {
    return `Moins de ${COVERAGE_RULES.minQuestions} questions relevées : le chiffre est donné, la règle ne s’applique pas.`
  }
  const { minCovered, maxSkipped } = coverageBounds(figures.total)
  const plural = (count: number): string => (count > 1 ? 's' : '')
  const rule = `il fallait au moins ${minCovered} traitée${plural(minCovered)} et au plus ${maxSkipped} écartée${plural(maxSkipped)}`
  // Espace insécable avant le point-virgule : à 375 px il ne doit pas ouvrir une ligne.
  const skipped = figures.skipped > 0 ? `\u00a0; ${figures.skipped} écartée${plural(figures.skipped)} ici` : ''
  return `${figures.meetsThreshold ? 'Seuil atteint' : 'Seuil non atteint'} : ${rule}${skipped}.`
}

/** Ce que la règle a fait de la page, quand elle n'a pas été atteinte. */
export function coverageConsequence(mode: 'observe' | 'block'): string {
  return mode === 'observe'
    ? 'Le contrôle des questions est en observation : il ne bloque pas encore la publication.'
    : 'La page a été retenue au contrôle avant publication pour cette raison.'
}

export type QuestionOutcomeTone = 'success' | 'muted' | 'warning'

/** Le sort d'une question, en deux temps : un mot court (badge) et son détail. */
export function questionOutcome(question: CheckedQuestion): { label: string; detail: string; tone: QuestionOutcomeTone } {
  switch (question.status) {
    case 'covered':
      return { label: 'Traitée', detail: `sous « ${question.heading} »`, tone: 'success' }
    case 'skipped':
      return { label: 'Écartée', detail: question.reason, tone: 'muted' }
    case 'missing':
      return {
        label: 'Sans réponse',
        detail: question.heading
          ? `« ${question.heading} » : ${MISSING_CAUSE_LABELS[question.cause]}`
          : MISSING_CAUSE_LABELS[question.cause],
        tone: 'warning',
      }
  }
}
