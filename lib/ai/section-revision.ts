// ─────────────────────────────────────────────────────────────────────────────
// Targeted revision — asking the writer for the missing sections only
// (SERP-6, décision 37 ; docs/cadrage.md § 3.12)
// ─────────────────────────────────────────────────────────────────────────────
//
// The model gets the whole page and the list of what it lacks, and returns ONLY
// the sections to add, each with the heading it goes after. Where they go and
// what is refused is decided by lib/pipeline/targeted-revision.ts; the page then
// goes through the whole check again (lib/scheduler/cron.ts), not just the rule
// that refused it: an insertion can create a duplicate heading or push the
// keyword density up.
//
// Never throws. An unusable answer — the provider down, invalid JSON, not one
// insertable section — comes back as `usable: false`, and the next attempt is
// a full rewrite (§ 3.12).

import { AUDIT_THRESHOLDS } from '@/lib/pipeline/seo-audit'
import { insertSections, type InsertedSection, type InsertionResult, type ProposedSection, type RevisionGaps } from '@/lib/pipeline/targeted-revision'
import { normalizeForMatch } from '@/src/core/domain/text/text-utils'
import type { DeclaredCoverage } from '@/src/core/domain/serp/coverage'
import { countHtmlWords, estimateMaxOutputTokens, parseAiJsonObject } from './openai'
import { resolveSearchIntent, writerSystemPrompt, type GeneratedSeoPage, type PageTypeGenerateOptions } from './page-types'
import { generateJson } from './provider'
import { buildOfferWriterBlock } from '@/lib/offer/prompt-block'
import type { OfferProfileFields } from '@/src/core/domain/offer/profile'

/** A heading and its section, more or less: what one answered question costs. */
const WORDS_PER_QUESTION = 150

export interface SectionRevisionInput {
  /** The page as the model wrote it, before linking: the pipeline links the revised page again. */
  page: GeneratedSeoPage
  gaps: RevisionGaps
  /** The options the page was generated with: same writer, same model. */
  options: PageTypeGenerateOptions
}

export type SectionRevisionOutcome =
  | { usable: true; page: GeneratedSeoPage; inserted: InsertedSection[]; refused: InsertionResult['refused'] }
  | { usable: false; cause: string }

export async function reviseMissingSections(input: SectionRevisionInput): Promise<SectionRevisionOutcome> {
  const { page, gaps, options } = input
  const mainKeyword = page.focusKeyword || options.planBrief?.target_keyword || `${options.businessType} ${options.city}`.trim()

  let raw: string
  let standIn: string | undefined
  try {
    raw = await generateJson({
      systemPrompt: writerSystemPrompt({
        pageType: options.pageType,
        city: options.city,
        searchIntent: resolveSearchIntent(options.planBrief?.search_intent, mainKeyword, options.pageType),
      }),
      userPrompt: buildSectionRevisionPrompt({ page, gaps, mainKeyword, city: options.city, businessName: options.businessName, offer: options.offer }),
      model: options.model ?? 'claude-haiku',
      maxTokens: estimateMaxOutputTokens(gaps.missingWords + gaps.questions.length * WORDS_PER_QUESTION),
      temperature: 0.6,
      standIn: true,
      onStandIn: (claude) => { standIn = claude },
    })
  } catch (error) {
    return { usable: false, cause: `le modèle n'a pas répondu : ${error instanceof Error ? error.message : String(error)}` }
  }

  let proposed: ProposedSection[]
  try {
    proposed = readProposedSections(parseAiJsonObject(raw, `révision ciblée ${options.pageType} ${mainKeyword}`), gaps.questions)
  } catch (error) {
    return { usable: false, cause: error instanceof Error ? error.message : String(error) }
  }
  if (proposed.length === 0) return { usable: false, cause: 'aucune section proposée' }

  const result = insertSections(page.htmlContent, proposed, (page.faqItems ?? []).map((item) => item.q))
  if (result.inserted.length === 0) {
    return { usable: false, cause: `aucune section insérable (${result.refused.map((entry) => entry.reason).join(', ')})` }
  }

  const questionCoverage = answerQuestions(page.questionCoverage, result.inserted)
  const words = countHtmlWords(result.html)
  return {
    usable: true,
    page: {
      ...page,
      htmlContent: result.html,
      estimatedWordCount: words,
      readingTimeMinutes: Math.max(1, Math.ceil(words / 200)),
      ...(questionCoverage ? { questionCoverage } : {}),
      // The campaign's writer could not answer and Claude added the sections:
      // the page says so, as it does when Claude writes it whole.
      ...(standIn && !page.standInWriter ? { standInWriter: standIn } : {}),
    },
    inserted: result.inserted,
    refused: result.refused,
  }
}

/**
 * What the writer is asked: the gaps first, then the rules an added section
 * must keep, then the page. The questions are numbered so that the answer can
 * name the one each section treats without having to copy it exactly.
 */
export function buildSectionRevisionPrompt(opts: {
  page: Pick<GeneratedSeoPage, 'title' | 'htmlContent'>
  gaps: RevisionGaps
  mainKeyword: string
  city: string
  businessName: string
  /** The validated offer sheet the page was written from (M1): its facts stay usable. */
  offer?: OfferProfileFields | null
}): string {
  const T = AUDIT_THRESHOLDS
  const { gaps } = opts
  const lines: string[] = [
    "PAGE À COMPLÉTER — elle a été refusée au contrôle avant publication pour ce qui manque ci-dessous, et pour rien d'autre.",
    "Tu ne réécris pas la page : tu écris seulement les sections à AJOUTER. Tout ce qui est déjà écrit reste tel quel.",
    '',
    `Sujet : « ${opts.mainKeyword} »${opts.city.trim() ? ` — ${opts.city.trim()}` : ''} · Entreprise : ${opts.businessName}`,
    `Titre de la page : ${opts.page.title}`,
    '',
    'CE QUI MANQUE :',
  ]

  if (gaps.missingWords > 0) {
    const where = gaps.thinSections.length > 0
      ? `, de préférence sous ${gaps.thinSections.map((title) => `« ${title} »`).join(' et ')}, les sections les plus courtes de la page`
      : ''
    lines.push(
      `- Il manque environ ${gaps.missingWords} mots. Ajoute des sections qui approfondissent le sujet (étapes, cas de figure, critères de choix, contraintes du métier)${where}.`
    )
  }

  if (gaps.questions.length > 0) {
    lines.push(
      `- Ces questions, réellement posées sur Google et Bing, n'ont pas de section. Chacune demande un titre H2 ou H3 qui y répond dès sa première phrase, suivi d'au moins 40 mots :`,
      ...gaps.questions.map((question, index) => `  ${index + 1}. ${question}`)
    )
  }

  lines.push(
    '',
    'RÈGLES DES AJOUTS :',
    '- Chaque section commence par un <h2> ou un <h3>, puis des paragraphes <p>, au besoin une liste <ul>. Jamais de <h1>, jamais de lien <a>, jamais de nouvelle question de FAQ : la FAQ ne change pas.',
    '- Un <h3> complète la section après laquelle il est placé ; un <h2> ouvre un sujet nouveau.',
    "- Un titre nouveau, jamais celui d'une section existante.",
    '- Rien de ce que la page dit déjà : du neuf, utile au lecteur.',
    `- Paragraphes de ${T.paragraphMaxWords} mots au plus.`,
    `- L'expression exacte « ${opts.mainKeyword} » au plus une fois dans l'ensemble des ajouts.`,
    opts.offer
      ? "- Aucun chiffre, prix, délai, avis, témoignage, numéro de téléphone ni adresse qui ne figure pas déjà dans la page ou dans la fiche offre : rien d'inventé."
      : "- Aucun chiffre, prix, délai, avis, témoignage, numéro de téléphone ni adresse qui ne figure pas déjà dans la page : rien d'inventé.",
    '- Aucune requête recopiée telle quelle, aucun mot écrit sans ses accents.',
    ...(opts.offer ? [buildOfferWriterBlock(opts.offer)] : []),
    '',
    'LA PAGE ACTUELLE :',
    opts.page.htmlContent,
    '',
    'RÉPONSE — JSON uniquement, sans markdown :',
    `{"sections": [{"after": "un titre H2 ou H3 de la page actuelle, recopié mot pour mot", "html": "<h2>…</h2><p>…</p>"${gaps.questions.length > 0 ? ', "question": 0' : ''}}]}`,
    '- "after" : la section se place à la fin de celle que ce titre ouvre.',
  )

  if (gaps.questions.length > 0) {
    lines.push('- "question" : le numéro de la question à laquelle la section répond, 0 si elle n\'en traite aucune.')
  }

  return lines.join('\n')
}

/** The model's sections, read without trusting their shape. */
function readProposedSections(parsed: Record<string, unknown>, questions: readonly string[]): ProposedSection[] {
  const sections = Array.isArray(parsed.sections) ? parsed.sections : []
  return sections
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => {
      const number = typeof item.question === 'number' ? item.question : Number(item.question)
      const question = Number.isInteger(number) && number >= 1 ? questions[number - 1] : undefined
      return {
        after: typeof item.after === 'string' ? item.after.trim() : '',
        html: typeof item.html === 'string' ? item.html : '',
        ...(question ? { question } : {}),
      }
    })
    .filter((section) => section.html.trim())
}

/** A question now answered by an added section takes that section's heading. */
function answerQuestions(
  coverage: readonly DeclaredCoverage[] | undefined,
  inserted: readonly InsertedSection[]
): DeclaredCoverage[] | undefined {
  const answered = inserted.filter((section) => section.question)
  if (!coverage || answered.length === 0) return undefined

  return coverage.map((entry) => {
    const section = answered.find((candidate) => normalizeForMatch(candidate.question ?? '') === normalizeForMatch(entry.question))
    return section ? { question: entry.question, heading: section.heading, skippedBecause: null } : entry
  })
}
