import { generateJson } from './provider'
import type { PageType, PlanItemBrief } from '@/lib/types'
import {
  AiOutputError,
  DIRECT_ANSWER_RULES,
  FACTUAL_INTEGRITY_RULES,
  READER_FIRST_RULES,
  buildAuthorityRules,
  countHtmlWords,
  countWords,
  estimateMaxOutputTokens,
  firstNonEmpty,
  parseAiJsonObject,
  todayIso,
  type GeneratedPage,
  type PageAnomaly,
} from './openai'
import { createFullRagContextBuilder, type RagGenerationContext } from './full-rag-context'
import { buildExistingAwarenessBlock } from '@/lib/existing/prompt-block'
import { AUDIT_THRESHOLDS, requiredCity } from '@/lib/pipeline/seo-audit'
import { MIN_LENGTH_RATIO, boundTargetLength } from '@/lib/pipeline/word-count'
import type { EditorialAction } from '@/src/core/domain/existing/action'
import { COVERAGE_RULES, readDeclaredCoverage } from '@/src/core/domain/serp/coverage'
import { hasResearchToShare, serpWasRead, type SearchResearch } from '@/src/core/domain/serp/research'
import { formOfResearch, type SerpForm, type SerpFormReading } from '@/src/core/domain/serp/form'
import type { InventoryEntry, InventoryFreshness } from '@/src/core/domain/existing/inventory'
import type { OfferProfileFields } from '@/src/core/domain/offer/profile'
import { buildPageSchemas } from '@/src/core/domain/page/json-ld'
import { extractHeadingOutline } from '@/src/core/domain/text/text-utils'
import { buildOfferWriterBlock } from '@/lib/offer/prompt-block'

export interface PageTypeGenerateOptions {
  /**
   * Where the page sits in the site's structure — 'pillar' for a parent page,
   * anything else for a page (M2, TYP-6). Stored with the page and read by the
   * internal mesh; the prompt NEVER reads it: a page's form follows its subject
   * and its SERP, not a type chosen before anyone looked (TYP-2).
   */
  pageType: PageType
  city: string
  department: string
  businessType: string
  businessName: string
  keywords: string[]
  siteUrl: string
  targetLength?: number
  model?: string
  enableExternalLinks?: boolean
  externalLinkCount?: number
  /** The parent page this page belongs under, when it has one: linked in the text. */
  pillarSlug?: string
  pillarTitle?: string
  /**
   * The address this page will have, already written to `generations.slug`.
   *
   * REQUIRED, and required is the point. The slug used to be an OUTPUT of the
   * model, arbitrated against the existing pages only after the page had been
   * paid for; it is now an INPUT, reserved before the first token, with the
   * partial unique index (site_id, slug) as the arbiter. A caller that has
   * nothing to reserve — the cluster route — resolves it with `resolveFreeSlug`
   * and passes the result here.
   */
  reservedSlug: string
  /**
   * The pages of the site closest to this subject, ALREADY sorted by proximity.
   *
   * This module does not sort and does not fetch: it shows the first few. What
   * it replaces was `existingSlugs` and `existingKeywords`, two arrays of bare
   * strings from which no model could say how its page differed — a slug carries
   * neither a title, nor a meta description, nor a promise.
   */
  inventoryNeighbours: readonly InventoryEntry[]
  /**
   * What this generation does to the existing site: create, refresh, or skip.
   */
  action: EditorialAction
  /**
   * How much the list above can be trusted, and since when.
   *
   * Carried alongside the neighbours rather than derived from them, because an
   * empty list has two very different meanings — "this site has no page on the
   * subject" and "we have not looked at this site in two months" — and the
   * prompt must not present the second as the first.
   */
  inventoryFreshness: InventoryFreshness
  planBrief?: PlanItemBrief
  googleContext?: import('@/lib/google/context').GoogleContext | null
  enableRag?: boolean
  // Full RAG integration
  siteId?: string
  campaignId?: string
  /**
   * Why the previous attempt at THIS page was refused, one actionable line per
   * blocking finding (`PipelineReport.reasons`).
   *
   * Set only by the campaign runner when it regenerates a page the gate refused
   * (lib/scheduler/cron.ts). Absent or empty, the prompt is exactly what it was.
   */
  revisionFeedback?: readonly string[]
  /**
   * What Google and Bing show on this page's keyword, read just before writing
   * (SERP-1 à SERP-4, lib/serp/research.ts). Read ONCE per page: every attempt
   * gets the same sheet, and the page carries it into `page_payload`.
   */
  searchResearch?: SearchResearch
  /**
   * The campaign's offer sheet, VALIDATED (M1, OFF-3): what the business sells,
   * where, how, its guarantees and proofs. The only source of facts about the
   * business besides the Google Business Profile. Absent or null — no sheet, or
   * a draft — and the prompt is exactly what it was before M1.
   */
  offer?: OfferProfileFields | null
}

export interface GeneratedSeoPage extends GeneratedPage {
  pageType: PageType
  /**
   * The Claude model that wrote the page because OpenAI could not — absent when
   * the campaign's own model did. Stored as the generation's `ai_model`.
   */
  standInWriter?: string
  externalLinks: Array<{ url: string; anchor: string; domain: string; relevance: string }>
  parentSlug?: string
  relatedSlugs: string[]
  /**
   * Always present here (empty when the page is clean), unlike on
   * `GeneratedPage` where legacy rows rebuilt from scalar columns have none.
   */
  anomalies: PageAnomaly[]
  // RAG stats
  ragStats?: {
    buildTimeMs: number
    sourcesUsed: string[]
    keywordsIncluded: number
    examplesFound: number
    linksSuggested: number
  }
  // RAG context for reference
  ragContext?: {
    taxonomy?: string
    competitor?: string
    google?: string
    structure?: string
  }
}

export { AiOutputError }
export type { PageAnomaly }

// ─── Search intent ─────────────────────────────────────────────────────────

/**
 * The four intents Google separates. The intent says what the reader wants from
 * the page — and therefore the format, the tone and the CTA. Without it, every
 * page ends up written like an informational article with a generic
 * "contactez-nous" at the bottom.
 */
export type SearchIntent = 'informationnelle' | 'commerciale' | 'transactionnelle' | 'navigationnelle'

const INTENT_MARKERS: Array<{ intent: SearchIntent; markers: RegExp }> = [
  // Navigational first: "horaires", "adresse" are unambiguous, while "prix" or
  // "avis" also appear inside commercial and transactional queries.
  {
    intent: 'navigationnelle',
    markers: /\b(horaires?|adresse|itineraire|itinéraire|ou\s+se\s+trouve|où\s+se\s+trouve|telephone|téléphone|numero|numéro|coordonnees|coordonnées|ouvert\s+maintenant|acces|accès)\b/i,
  },
  {
    intent: 'transactionnelle',
    markers: /\b(devis|prix|tarifs?|combien\s+coute|combien\s+coûte|pas\s+cher|acheter|commander|reserver|réserver|urgence|urgent|depannage|dépannage|installation|installer|remplacement|rendez-?vous|contact|intervention|24h|7j)\b/i,
  },
  {
    intent: 'commerciale',
    markers: /\b(meilleurs?|comparatif|comparaison|avis|top\s?\d*|classement|alternative|versus|\bvs\b|quel|quelle|choisir|selection|sélection|guide\s+d'achat)\b/i,
  },
  {
    intent: 'informationnelle',
    markers: /\b(comment|pourquoi|qu'est-ce|quest-ce|definition|définition|quand|difference|différence|faut-il|peut-on|guide|etapes|étapes)\b/i,
  },
]

/**
 * Qualify the intent of a page.
 *
 * The plan brief already carries a `search_intent` field, so it wins whenever it
 * is readable. Otherwise the intent is deduced from the target query, and a
 * query that says nothing reads as informational — what the page type used to
 * decide for a « page fille », the one most pages were (M2).
 */
export function resolveSearchIntent(briefIntent: string | undefined, targetKeyword: string): SearchIntent {
  const declared = normalizeDeclaredIntent(briefIntent)
  if (declared) return declared

  for (const { intent, markers } of INTENT_MARKERS) {
    if (markers.test(targetKeyword)) return intent
  }

  return 'informationnelle'
}

function normalizeDeclaredIntent(raw: string | undefined): SearchIntent | null {
  if (!raw) return null
  const value = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

  if (/transaction|achat|conversion|commande|devis/.test(value)) return 'transactionnelle'
  if (/commercial|comparai|comparat|investigation|consideration/.test(value)) return 'commerciale'
  if (/navigation|marque|local\s?pack|contact/.test(value)) return 'navigationnelle'
  // « locale » is what plans written before M2 declared for a local pack page:
  // someone looking for a provider in a town, read as transactional then.
  if (/\blocale?\b/.test(value)) return 'transactionnelle'
  if (/information|educat|decouverte|apprentissage/.test(value)) return 'informationnelle'
  return null
}

const INTENT_DIRECTIVES: Record<SearchIntent, string> = {
  informationnelle: `
INTENTION : INFORMATIONNELLE (le lecteur veut comprendre, pas acheter maintenant).
- Format : reponse d'abord, explication ensuite. H2 formules en questions reelles (People Also Ask).
- Ton pedagogique et neutre. Etapes numerotees, definitions courtes, cas de figure concrets.
- Aucun argumentaire commercial dans les 3 premieres sections.
- CTA final unique et non agressif : proposer un accompagnement ou un diagnostic, pas "achetez".
- Pas de prix, pas de promesse commerciale.`,
  commerciale: `
INTENTION : COMMERCIALE (le lecteur compare avant de choisir).
- Format : criteres de choix explicites AVANT toute recommandation, puis tableau comparatif lisible.
- Presenter honnetement avantages ET limites de chaque option, y compris la notre.
- Ne JAMAIS attribuer un defaut, un prix ou un chiffre a un concurrent nomme : en droit francais la
  publicite comparative doit etre objective, verifiable et non denigrante. Comparer des CATEGORIES
  d'offres (artisan independant, grande enseigne, plateforme) plutot que denigrer une marque.
- Conclusion contextuelle : "si votre besoin est X, alors Y" — pas de "nous sommes les meilleurs".
- CTA : demander un conseil / comparer une solution adaptee.`,
  transactionnelle: `
INTENTION : TRANSACTIONNELLE (le lecteur veut passer a l'action maintenant).
- Format : la reponse directe dit ce que le lecteur obtient et comment l'obtenir.
- Infos operationnelles tot dans la page : zone d'intervention, delai, deroule de la prestation,
  ce qui est inclus. Uniquement des elements fournis ; sinon rester qualitatif.
- CTA present 3 fois : apres la reponse directe, au milieu, en fin de page. Verbes d'action.
- Lever les freins dans la FAQ (delai, deroulement, prise en charge, zone couverte).
- Aucun prix chiffre sauf tarif reellement fourni.`,
  navigationnelle: `
INTENTION : NAVIGATIONNELLE (le lecteur cherche a joindre ou situer l'etablissement).
- Format : NAP (nom, adresse, telephone) et horaires en haut de page si ces donnees sont fournies.
- Ajouter acces, zones desservies, points de repere du quartier.
- Contenu court et dense, aucun remplissage editorial avant l'information pratique.
- CTA : appeler / obtenir l'itineraire / prendre rendez-vous.
- Si une donnee NAP n'est pas fournie, ne pas l'inventer : ecrire la section sans elle.`,
}

// ─── The form of a page ────────────────────────────────────────────────────

/**
 * How a page is shaped, the same for every page since M2 (R5, TYP-2).
 *
 * Each of the five page types used to bring its own required sections
 * (`comparison_table`, `scores`, `areas_served`…), its own address template
 * (« alternative-a-[concurrent]-[service]-[ville]-[annee] »), its own FAQ
 * minimum and a length multiplier. They fought the brief's outline and the
 * questions read on Google, and the model averaged the three; the template
 * fought the reserved address. What is left is the reader: the direct answer
 * and the FAQ are the only fixed parts, everything else follows the subject,
 * the intent and what already ranks.
 */
const PAGE_FORM_RULES = `
FORME DE LA PAGE (la meme regle pour toutes les pages) :
- Deux elements seulement sont fixes : la reponse directe juste apres le H1, et la FAQ en fin de page.
- Le reste suit le sujet, l'intention du lecteur et ce que montrent les pages qui se classent deja
  (section « Ce que les gens cherchent » quand elle est fournie) : les sous-titres sont ceux dont le lecteur a
  besoin, dans l'ordre ou il en a besoin. Aucun gabarit, aucune section ajoutee pour faire complet.
- Un sous-titre formule en question commence par y repondre directement, en une ou deux phrases, SANS
  etiquette ("Réponse courte :" est interdit).
- Le sujet se decline avec le vocabulaire du metier (synonymes, formulations voisines) plutot que repete a
  l'identique.
- Une ville, un quartier ou un repere n'apparait que lorsqu'il apporte une information utile au lecteur :
  jamais une liste de lieux pour paraitre local.
`.trim()

// ─── Generation ────────────────────────────────────────────────────────────

/**
 * How many words the page should actually contain.
 *
 * Since L12a the median of the page's OWN competitors wins (§ 3.9, décision
 * 34): measured on its final keyword, just before writing. The brief's figure
 * was measured, at best, on the root query of the plan closest to the subject.
 *
 * Without that measurement, the brief wins when it carries a figure, because
 * that figure is a measurement: the planner derives it from the median length
 * of the pages ranking for the target query. The campaign's `target_length`
 * comes last — a choice made before anyone looked at the SERP. It is no longer
 * multiplied by a page type (×2.5 for a pillar): that is how a query whose
 * competitors run ~1 100 words produced a 2 692-word page.
 *
 * Over-length is not harmless on a transactional local query — it dilutes the
 * answer, buries the booking intent, and costs tokens for text nobody reads.
 *
 * Either way the result stays within the bounds (GEN-3, TYP-5).
 */
export function resolveGenerationLength(
  briefWordCount: number | undefined,
  campaignTargetLength: number,
  measuredMedian?: number | null
): number {
  if (measuredMedian && measuredMedian > 0) return boundTargetLength(measuredMedian)
  const words = briefWordCount && briefWordCount >= MIN_CREDIBLE_BRIEF_WORDS ? briefWordCount : campaignTargetLength
  return boundTargetLength(words)
}

/**
 * Below this, a brief's word count is treated as noise rather than a measurement.
 *
 * A malformed plan item or a SERP of one-line directory listings can yield a
 * figure so low that honouring it would produce a page too thin to rank at all —
 * the failure mode the quality gate exists to prevent.
 */
const MIN_CREDIBLE_BRIEF_WORDS = 300

export async function generateSeoPage(opts: PageTypeGenerateOptions): Promise<GeneratedSeoPage> {
  const {
    pageType,
    city,
    department,
    businessType,
    businessName,
    keywords,
    siteUrl,
    targetLength = 800,
    model = 'claude-haiku',
    enableExternalLinks = true,
    externalLinkCount = 3,
    pillarSlug,
    pillarTitle,
    planBrief,
    enableRag = true,
    siteId: explicitSiteId,
  } = opts

  const adjustedLength = resolveGenerationLength(
    planBrief?.estimated_word_count,
    targetLength,
    opts.searchResearch?.medianWordCount
  )
  const mainKeyword = planBrief?.target_keyword || `${businessType} ${city}`.trim()
  const searchIntent = resolveSearchIntent(planBrief?.search_intent, mainKeyword)

  // Build FULL RAG context if RAG is enabled.
  //
  // The gate is `enableRag` alone, deliberately. Gating on `siteId` as well
  // made the URL fallback below unreachable — it sat inside the very block it
  // was supposed to unlock — so any caller that knew the site only by URL
  // silently generated without retrieval.
  let fullRagContext: RagGenerationContext | undefined = undefined
  if (enableRag) {
    try {
      const builder = createFullRagContextBuilder({ enabled: true })
      const resolvedSiteId = explicitSiteId || await getSiteIdFromUrl(opts.siteUrl)
      if (resolvedSiteId) {
        // Get campaign from siteId if not provided
        const campaign = opts.planBrief ? undefined : await getCampaignFromSite(resolvedSiteId)

        fullRagContext = await builder.buildContext({
          siteId: resolvedSiteId,
          campaign: campaign || {
            id: '',
            name: '',
            business_type: businessType,
            business_name: businessName,
            keywords,
            department,
            communes: city ? [city] : [],
            frequency_hours: 24,
            ai_model: model,
            target_length: targetLength,
            is_active: true,
            auto_publish: false,
            publish_status: 'draft' as const,
            site_id: resolvedSiteId,
            created_at: '',
            updated_at: '',
          },
          pageType,
          focusKeyword: mainKeyword,
          secondaryKeywords: keywords,
          city,
          department,
          planBrief,
        })
      }
    } catch (error) {
      console.warn('[generateSeoPage] Full RAG context build failed:', error)
    }
  }

  const systemPrompt = writerSystemPrompt({ city, searchIntent })
  const userPrompt = buildUserPrompt({
    city,
    department,
    businessType,
    businessName,
    keywords,
    siteUrl,
    adjustedLength,
    enableExternalLinks,
    externalLinkCount,
    pillarSlug,
    pillarTitle,
    // ONE block about what the site already carries, built once, here.
    //
    // Two used to travel in this same prompt: the "ANTI-DOUBLON (CRITIQUE)"
    // section below and `buildAntiDuplicateBlock` inside the RAG context, on the
    // same corpus, at two different truncations, under two different headings.
    existingAwareness: buildExistingAwarenessBlock({
      reservedSlug: opts.reservedSlug,
      neighbours: opts.inventoryNeighbours,
      action: opts.action,
      freshness: opts.inventoryFreshness,
    }),
    planBrief,
    googleContext: opts.googleContext || undefined,
    fullRagContext,
    searchIntent,
    revisionFeedback: opts.revisionFeedback,
    searchResearch: opts.searchResearch,
    offer: opts.offer,
  })

  // Claude writes when OpenAI cannot (owner's decision of 01/12/2026, IA-4):
  // a slot that dies on an empty account is a page lost, a page written by
  // another model is a page that says who wrote it.
  let standInWriter: string | undefined
  const raw = await generateJson({
    systemPrompt,
    userPrompt,
    // The old flat budget (8000 tokens above 1500 words) truncated every pillar
    // page, which is the surest way to land under the length target.
    maxTokens: estimateMaxOutputTokens(adjustedLength),
    model,
    temperature: 0.6,
    standIn: true,
    onStandIn: (claude) => { standInWriter = claude },
  })

  const body = parseAiJsonObject(raw, `page ${mainKeyword}`)

  // The second call (TYP-4): the title and the meta description, written from
  // the page now that it exists. Short, so it is never the part that is cut.
  const metadata = await writeMetadata({
    body,
    mainKeyword,
    businessName,
    city,
    searchIntent,
    proposedTitle: planBrief?.proposed_title,
    revisionFeedback: opts.revisionFeedback,
    model,
    onStandIn: (claude) => { standInWriter = claude },
  })

  const page = normalizeResponse({ ...body, ...metadata }, opts, adjustedLength, searchIntent, fullRagContext)
  return standInWriter ? { ...page, standInWriter } : page
}

/** Enough for a title, a meta description and eight variants, with room to spare. */
const METADATA_MAX_TOKENS = 700

/**
 * The page's metadata, or nothing when the call fails: the page is already
 * paid for, and the missing title or meta description is then reported by
 * `normalizeResponse` as the blocking anomaly it has always been.
 */
async function writeMetadata(opts: {
  body: Record<string, unknown>
  mainKeyword: string
  businessName: string
  city: string
  searchIntent: SearchIntent
  proposedTitle?: string
  revisionFeedback?: readonly string[]
  model: string
  onStandIn: (claude: string) => void
}): Promise<Record<string, unknown>> {
  const html = typeof opts.body.htmlContent === 'string' ? opts.body.htmlContent : ''
  const outline = extractHeadingOutline(html)
  try {
    const raw = await generateJson({
      systemPrompt: METADATA_SYSTEM_PROMPT,
      userPrompt: buildMetadataPrompt({
        mainKeyword: opts.mainKeyword,
        businessName: opts.businessName,
        city: opts.city,
        searchIntent: opts.searchIntent,
        proposedTitle: opts.proposedTitle,
        h1: outline.find((heading) => heading.level === 1)?.text ?? '',
        directAnswer: firstNonEmpty(opts.body.directAnswer),
        headings: outline.filter((heading) => heading.level === 2).map((heading) => heading.text),
        revisionFeedback: opts.revisionFeedback,
      }),
      maxTokens: METADATA_MAX_TOKENS,
      model: opts.model,
      temperature: 0.4,
      standIn: true,
      onStandIn: opts.onStandIn,
    })
    const parsed = parseAiJsonObject(raw, `metadonnees ${opts.mainKeyword}`)
    return {
      title: parsed.title,
      metaDescription: parsed.metaDescription,
      secondaryKeywords: parsed.secondaryKeywords,
    }
  } catch (error) {
    console.warn('[generateSeoPage] metadata call failed:', error instanceof Error ? error.message : String(error))
    return {}
  }
}

/**
 * The system prompt a page is written under: the page itself, and its targeted
 * revision (SERP-6, lib/ai/section-revision.ts) — the sections added to a page
 * are written by the same writer, with the same rules.
 */
export function writerSystemPrompt(opts: { city: string; searchIntent: SearchIntent }): string {
  return buildSystemPrompt(opts.searchIntent, !opts.city.trim())
}

/**
 * No town to target: the business sells nationwide (lib/geo/scope.ts).
 *
 * Placed right after the form of the page, which speaks of towns and local
 * landmarks: this has to outrank it, not sit somewhere it can win.
 */
const NATIONAL_SCOPE_RULES = `
PORTEE NATIONALE (prime sur toute consigne d'ancrage local de ce prompt) :
- L'entreprise vend dans toute la France : aucune ville, aucun departement, aucun quartier n'est vise.
- N'ajoute aucun lieu au title, au H1, aux sous-titres ni au texte pour paraitre proche. Un lieu n'apparait
  que s'il fait partie du sujet lui-meme.
- La proximite se remplace par ce qui compte a distance : mise en route, accompagnement, disponibilite.
- Ne dis jamais que l'activite est "nationale" ni qu'elle "ne depend d'aucune zone" : c'est une consigne de
  redaction, pas une information pour le lecteur. "Partout en France" suffit, une fois, la ou c'est utile.
`.trim()

export function buildSystemPrompt(searchIntent: SearchIntent, national = false): string {
  // A writer who knows SEO, not an SEO expert who writes. The persona this
  // replaced — "Google Certified Partner", "RankMath 100/100" — wrote the way it
  // was described: for the score, with the strategy showing through the text.
  return `Tu es un redacteur web francophone experimente, qui ecrit pour les clients de l'entreprise avec la precision d'un professionnel du metier.
Tu maitrises le referencement (SEO, GEO, E-E-A-T, schema.org, maillage interne et externe) : il organise la page, il ne se lit jamais dans le texte.

${PAGE_FORM_RULES}
${national ? `\n${NATIONAL_SCOPE_RULES}\n` : ''}
${INTENT_DIRECTIVES[searchIntent].trim()}

REGLES ABSOLUES:
- Reponds UNIQUEMENT en JSON valide, sans markdown, sans backticks.
- Le contenu est unique et naturel : un professionnel du metier le trouve juste, un client le trouve utile.
- Appuie-toi sur des elements concrets: etapes, cas de figure, contraintes locales, vocabulaire metier.
- Varie les formulations et la structure des phrases.

${READER_FIRST_RULES}

${FACTUAL_INTEGRITY_RULES}
`.trim()
}

export function buildUserPrompt(opts: {
  city: string
  department: string
  businessType: string
  businessName: string
  keywords: string[]
  siteUrl: string
  adjustedLength: number
  enableExternalLinks: boolean
  externalLinkCount: number
  /** The parent page this page belongs to, linked from the text when given (TYP-6). */
  pillarSlug?: string
  pillarTitle?: string
  /** Already rendered by lib/existing/prompt-block.ts. Inserted verbatim. */
  existingAwareness: string
  planBrief?: PlanItemBrief
  googleContext?: import('@/lib/google/context').GoogleContext
  fullRagContext?: RagGenerationContext
  searchIntent: SearchIntent
  today?: string
  /** See `PageTypeGenerateOptions.revisionFeedback`. */
  revisionFeedback?: readonly string[]
  /** See `PageTypeGenerateOptions.searchResearch`. */
  searchResearch?: SearchResearch
  /** See `PageTypeGenerateOptions.offer`. */
  offer?: OfferProfileFields | null
}): string {
  const mainKeyword = opts.planBrief?.target_keyword || `${opts.businessType} ${opts.city}`.trim()
  const isoDate = opts.today ?? todayIso()
  // The threshold the check before publication applies, said as it is.
  const minimumWords = Math.round(opts.adjustedLength * MIN_LENGTH_RATIO)
  // Upper bound stated to the model, kept below the gate's 150% warning so a
  // page that follows the prompt never trips it. The instruction used to be a
  // floor with no ceiling — written when the problem was a model that
  // under-wrote — and a model that obeys a floor writes past it indefinitely.
  const maximumWords = Math.round(opts.adjustedLength * 1.25)

  const parentBlock =
    opts.pillarSlug && opts.pillarTitle
      ? `
- Page mere du sujet : "${opts.pillarTitle}" (slug: /${opts.pillarSlug})
- La lier dans le texte, sur des mots qui disent ce que le lecteur y trouvera.`
      : ''

  const externalLinksBlock = opts.enableExternalLinks
    ? `
- Entre 1 et ${opts.externalLinkCount} liens externes vers des sources d'autorite REELLES (sites gouvernementaux, organismes officiels, Wikipedia, federations professionnelles).
- Chaque source appuie une affirmation precise de la page, et "anchor" reprend MOT POUR MOT des mots de cette phrase : le lien y est pose a la publication. Une source qui n'appuie rien n'est pas ajoutee.
- Une URL dont tu n'es pas certain est remplacee par la page d'accueil du domaine officiel. Jamais d'URL inventee.
- Format: {"url": "https://...", "anchor": "texte d'ancrage", "domain": "example.com", "relevance": "pourquoi ce lien est pertinent"}`
    : '- Pas de liens externes.'

  const briefBlock = opts.planBrief
    ? `
BRIEF DU PLAN:
- Titre cible: ${opts.planBrief.proposed_title}
- Slug cible: ${opts.planBrief.proposed_slug}
- Mot-cle focus cible: ${opts.planBrief.target_keyword}
- Intention declaree (usage interne): ${opts.planBrief.search_intent}
- Objectif: ${opts.planBrief.page_goal}
- Trame proposee: ${opts.planBrief.outline.join(' | ')}
- Regles SEO (a appliquer, jamais a ecrire dans la page): ${opts.planBrief.seo_rules.join(' | ')}
- Entites requises: ${opts.planBrief.required_entities.join(', ')}
- Maillage interne suggere: ${opts.planBrief.internal_link_targets.join(', ')}
- Insights concurrents a exploiter sans copier: ${opts.planBrief.competitor_insights.join(' | ') || 'aucun'}

La trame donne les sujets a couvrir : chaque point retenu devient un titre ecrit pour le lecteur, et ce que les
gens cherchent l'emporte sur elle. Un point qui decrit une tache de referencement (maillage, liens, ancres, pages a
creer, mots-cles) n'est pas une section : applique-le par des liens dans le texte, sans en parler.
Tu dois conserver le slug cible et le mot-cle focus cible dans la reponse JSON.`
    : ''

  const researchBlock = buildSearchResearchBlock(opts.searchResearch)
  const askedQuestions = opts.searchResearch?.questions.length ?? 0

  // The site's Search Console queries are no longer handed over (TYP-2): they
  // are the whole site's, not this subject's, and the model wrote about them —
  // another town, another service. The subject's own questions come from the
  // research above, read on its own query.
  const g = opts.googleContext?.gbp
  const googleBlock = g
    ? `
DONNEES GOOGLE BUSINESS PROFILE (REELLES — utiliser comme preuve sociale et coherence NAP):
- Nom officiel: ${g.businessName}
- Adresse: ${g.address}
- Telephone: ${g.phone}
- Horaires: ${g.hours}
- Note Google: ${g.averageRating}/5 (${g.reviewCount} avis)
- Avis clients recents: ${g.topReviews.slice(0, 5).map((r) => `"${r}"`).join(' | ') || 'aucun'}
- Services/categories: ${g.services.join(', ') || 'non renseigne'}
IMPORTANT: Utiliser les VRAIES informations ci-dessus (tel, adresse, horaires) dans le contenu. Ne pas inventer.
`
    : `
DONNEES GOOGLE BUSINESS PROFILE: AUCUNE.
=> Aucune adresse, aucun telephone, aucun horaire, aucune note et aucun avis client ne doivent
   apparaitre dans la page ni dans les schemas. Ecris les sections concernees sans ces elements.
`

  // Full RAG Context Block (using ALL sources: Taxonomy, Competitor, Google, RAG examples)
  let ragBlock = ''
  if (opts.fullRagContext) {
    const builder = createFullRagContextBuilder({ enabled: true })
    ragBlock = '\n\n' + builder.formatAsPrompt(opts.fullRagContext)
  }

  return `
Redige la page de ce sujet :

- Activite : ${opts.businessType}
- Entreprise : ${opts.businessName}
${opts.city
  ? `- Ville cible : ${opts.city}${opts.department ? ` (${opts.department})` : ''}`
  : '- Zone : toute la France (activite nationale), aucune ville ni region a viser'}
- Site web : ${opts.siteUrl}
- Mot-cle principal : "${mainKeyword}" (le sujet de la page ; ses MOTS s'ecrivent en francais correct)
- Mots-cles de la campagne (contexte seulement, la page ne traite que le mot-cle principal) : ${opts.keywords.join(', ')}
- Intention de recherche qualifiee : ${opts.searchIntent} (usage interne : elle regle le ton et le format, ne la nomme jamais)
- Longueur cible : ${opts.adjustedLength} a ${maximumWords} mots (mesuree sur les pages qui se positionnent deja)
- Date de publication : ${isoDate}
${parentBlock}${buildOfferWriterBlock(opts.offer ?? null)}
${briefBlock}
${researchBlock}
${googleBlock}${ragBlock}

${DIRECT_ANSWER_RULES}

${buildAuthorityRules(opts.businessName, isoDate)}

LONGUEUR:
Total attendu : ${opts.adjustedLength} a ${maximumWords} mots de texte reel (hors balises HTML), reponse directe comprise.
Cette fourchette vient de la longueur MEDIANE des pages qui se positionnent sur la requete cible.
La depasser ne fait pas mieux classer : cela dilue la reponse et enterre l'intention de l'utilisateur.
Chaque section prend la place que son sujet demande : couvrir le sujet dans la fourchette, puis s'arreter.

MAILLAGE EXTERNE:
${externalLinksBlock}

REPONDS EN JSON avec cette structure :
{
  "htmlContent": "HTML complet: H1, reponse directe, sections, FAQ, bloc auteur, CTA",
  "directAnswer": "40 a 60 mots, copie exacte du <p class='reponse-directe'> place juste apres le H1",
  "faqItems": [{"q": "la question, telle qu'elle est ecrite dans la FAQ de la page", "a": "sa reponse"}],
  "internalLinks": [{"anchor": "string", "suggestion": "slug d'une page coherente avec le sujet"}],
  "internalLinksHtml": ["<a href='/url'>ancre</a>"],
  "externalLinks": [{"url": "string", "anchor": "string", "domain": "string", "relevance": "string"}],
  "relatedSlugs": ["slugs de pages liees suggerees"],${askedQuestions > 0 ? `
  "questionCoverage": [{"question": "une question de CE QUE LES GENS CHERCHENT, recopiee", "heading": "le titre H2 ou H3, ou la question de FAQ, qui y repond, mot pour mot ; vide si ecartee", "skippedBecause": "pourquoi elle est ecartee ; vide si traitee"}] (une entree par question, les ${askedQuestions}),` : ''}
  "estimatedWordCount": number
}
Le title, la meta description et les donnees structurees (schema.org) s'ecrivent a part, une fois la page
redigee : ne les fournis pas.

${opts.existingAwareness}

${buildAuditChecklist({
    mainKeyword,
    city: opts.city,
    businessName: opts.businessName,
    enableExternalLinks: opts.enableExternalLinks,
    requiredEntities: opts.planBrief?.required_entities ?? [],
  })}

RAPPEL FINAL — LES QUATRE POINTS QUI DECIDENT DE LA VALIDATION DE CETTE PAGE :
1. LONGUEUR : le texte reel de htmlContent (hors balises) doit tenir entre ${opts.adjustedLength} et
   ${maximumWords} mots. En dessous de ${minimumWords} mots la page est REJETEE automatiquement.
   Au-dessus de ${maximumWords} elle est signalee comme diluee. Avant de repondre, developpe ce qui
   est trop court avec du contenu utile, RESSERRE ce qui deborde — jamais de repetition, de
   paraphrase ni de remplissage.
2. REPONSE DIRECTE : 40 a 60 mots juste apres le H1, autosuffisante, sans renvoi a la suite,
   recopiee a l'identique dans "directAnswer".
3. AUCUN FAIT INVENTE : pas de chiffre, de prix, de note, d'avis, de source ou de citation qui ne
   figure pas dans les donnees fournies ci-dessus. En cas de doute, supprime l'element.
4. ECRITE POUR LE LECTEUR : aucune donnee interne (requetes, Search Console, positions), aucun mot-cle
   recopie sans ses accents ni ses majuscules, aucune phrase sur la page elle-meme ("cette page pilier",
   "cluster", "maillage"), aucune etiquette repetee ("Réponse courte :"). Relis chaque section en te
   demandant si un client l'aurait trouvee utile ; sinon, reecris-la.
${buildRevisionBlock(opts.revisionFeedback)}`.trim()
}

/**
 * What the pre-publication audit checks, said to the model BEFORE it writes.
 *
 * Every figure comes from `AUDIT_THRESHOLDS` (lib/pipeline/seo-audit.ts), the
 * very constants the gate judges the page with. A prompt that asked for "a
 * question-shaped long title" while the gate refused titles over 70 characters
 * made the first attempt fail by construction and paid a regeneration to learn
 * what the prompt could have said. One source, so the two cannot drift apart.
 */
export function buildAuditChecklist(opts: {
  mainKeyword: string
  city: string
  businessName: string
  enableExternalLinks: boolean
  requiredEntities: readonly string[]
}): string {
  const T = AUDIT_THRESHOLDS
  const entities = opts.requiredEntities.filter(Boolean)
  // The town is required only when the keyword names it (TYP-5), like the gate.
  const city = requiredCity(opts.mainKeyword, opts.city)

  const lines = [
    `- Un seul H1, qui contient les mots du mot-cle focus. Hierarchie stricte : H2 puis H3, jamais de niveau saute, jamais de H3 avant le premier H2.`,
    `- Au moins ${T.h2MinLong} H2 (au moins ${T.h2MinShort} si la page fait moins de ${T.h2LongPageWords} mots), dont au moins ${T.questionHeadingsMin} formules en questions.`,
    `- Les mots du mot-cle focus apparaissent dans les ${T.introWords} premiers mots apres le H1. L'expression exacte ne depasse jamais ${Math.round(T.keywordDensityMax * 100)} % des mots, et n'apparait pas dans plus de la moitie des H2.`,
    `- Le premier <p> apres le H1 est la reponse directe : entre ${T.directAnswerMin} et ${T.directAnswerMax} mots, avant tout autre titre.`,
    `- Au moins une liste <ul> ou <ol>, ou un tableau <table>, dans le contenu.`,
    city ? `- "${city}" est nomme au moins ${T.cityMentionsMin} fois dans le texte.` : '',
    `- "${opts.businessName}" est nomme au moins une fois dans le texte.`,
    entities.length >= T.requiredEntitiesMinListed
      ? `- Citer ces entites dans le texte : ${entities.join(', ')}. Chacune dans une phrase qui dit quelque chose d'elle, jamais en enumeration.`
      : '',
    `- Au moins ${T.faqMin} questions FAQ, et faqItems reprend EXACTEMENT les questions de la FAQ visible, ni plus ni moins.`,
    opts.enableExternalLinks ? `- Au moins un lien externe https vers une source reelle et fiable.` : '',
    `- Chaque <img> a un alt non vide ; aucun lien vide ; aucun paragraphe repete ; aucun texte a completer ([VOTRE ...], TODO, lorem ipsum).`,
    `- Paragraphes de ${T.paragraphMaxWords} mots au plus, phrases courtes.`,
    `- Aucune requete recopiee telle quelle : un meme mot ecrit avec et sans ses accents ("creation" a cote de "création"), ou un sigle en minuscules ("seo", "ia", "pme"), fait refuser la page.`,
    `- Aucune phrase sur la page elle-meme ("cette page pilier", "cette page est optimisee") ni sur les donnees Search Console du site.`,
    `- Aucune etiquette repetee en tete de paragraphe ("Réponse courte :", "En bref :").`,
    `- Un H1 termine par "?" est une vraie question ("Comment… ?", "Quel… ?") ; sinon, pas de point d'interrogation.`,
  ].filter(Boolean)

  return `CONTROLE AVANT PUBLICATION — la page est verifiee automatiquement sur chacun de ces points, et refusee si l'un manque :\n${lines.join('\n')}`
}

/** What the check before publication asks of the title and the meta description, same source. */
export function buildMetadataChecklist(mainKeyword: string): string {
  const T = AUDIT_THRESHOLDS
  return [
    `- title : entre ${T.titleMin} et ${T.titleComfortMax} caracteres (jamais plus de ${T.titleMax}), avec les mots du mot-cle principal "${mainKeyword}". Une question longue-traine n'est acceptee que si elle tient dans cette longueur.`,
    `- Un title termine par "?" est une vraie question ("Comment… ?", "Quel… ?") ; sinon, pas de point d'interrogation.`,
    `- metaDescription : entre ${T.metaComfortMin} et ${T.metaComfortMax} caracteres.`,
  ].join('\n')
}

// ─── The second call: the short metadata ─────────────────────────────────────

/**
 * Written once the page exists, from the page (TYP-4). In the single answer they
 * came first, before a word of the page was written, and they promised what
 * the page then did not say: « Diagnostic offert » on 23/12/2026, where the
 * offer sheet and the page say « diagnostic chiffré ».
 */
export const METADATA_SYSTEM_PROMPT = `
Tu ecris le title et la meta description d'une page web francophone deja redigee, tels que Google les affiche.
- Tu n'affirmes RIEN que la page ne dise : aucune offre, gratuite, remise, garantie, chiffre, delai, zone ni
  prix qui ne figure pas dans les elements de la page fournis.
- Francais correct (accents, articles, majuscules) : les mots du mot-cle principal, jamais sa forme brute de
  requete ; un sigle s'ecrit en capitales (SEO, IA, PME).
- Le title dit le sujet et ce que le lecteur y trouve ; la meta description resume la reponse et invite a lire,
  sans formule creuse.
Reponds uniquement en JSON.
`.trim()

/** Only the refusals that concern the metadata: the page itself is not rewritten here. */
const METADATA_FEEDBACK = /\b(?:TITLE_|META_)|\btitle\b|meta description/i

export function buildMetadataPrompt(opts: {
  mainKeyword: string
  businessName: string
  city: string
  searchIntent: SearchIntent
  proposedTitle?: string
  h1: string
  directAnswer: string
  headings: readonly string[]
  revisionFeedback?: readonly string[]
}): string {
  const feedback = (opts.revisionFeedback ?? []).filter((line) => METADATA_FEEDBACK.test(line))
  return `
La page :
- Entreprise : ${opts.businessName}
- Zone : ${opts.city || 'toute la France, aucune ville'}
- Mot-cle principal : "${opts.mainKeyword}"
- Intention de recherche (usage interne, ne la nomme jamais) : ${opts.searchIntent}${opts.proposedTitle ? `
- Titre propose par le plan (a reprendre s'il convient, sinon a ameliorer) : ${opts.proposedTitle}` : ''}
- H1 : ${opts.h1 || '(absent)'}
- Reponse directe : ${opts.directAnswer || '(absente)'}
- Sous-titres : ${opts.headings.slice(0, 12).join(' | ') || '(aucun)'}

CONTROLE AVANT PUBLICATION — verifie automatiquement :
${buildMetadataChecklist(opts.mainKeyword)}

REPONDS EN JSON avec cette structure :
{
  "title": "string",
  "metaDescription": "string",
  "secondaryKeywords": ["8 variantes reelles du sujet : formulations voisines, questions longue-traine, services precis"]
}${buildRevisionBlock(feedback)}`.trim()
}

/**
 * The corrections a regeneration must make, placed LAST in the prompt.
 *
 * Last on purpose: it is the one part of this prompt that is specific to the
 * attempt, and the end of a long prompt is where an instruction is least likely
 * to be diluted. The address and the focus keyword are pinned explicitly — the
 * slug is already reserved and the keyword comes from the plan, so a model that
 * "fixed" a duplicate by moving either would produce a page the runner cannot
 * store where it was ordered.
 */
export function buildRevisionBlock(feedback: readonly string[] | undefined): string {
  const lines = (feedback ?? []).map(line => line.trim()).filter(Boolean)
  if (lines.length === 0) return ''

  return `

VERSION PRÉCÉDENTE REFUSÉE — CORRIGE IMPÉRATIVEMENT :
${lines.map(line => `- ${line}`).join('\n')}
Ne change ni l'adresse ni le mot-clé principal.
Si une page existante est citée (doublon, titre ou meta trop proche, même requête), démarque-toi
d'elle : autre angle, autre title, autre meta description, contenu réécrit — jamais une paraphrase.
Toutes les autres consignes ci-dessus restent valables.`
}

/**
 * « Ce que les gens cherchent » (SERP-4, § 3.11): what Google and Bing show on
 * this page's keyword, turned into instructions.
 *
 * The questions are the part that matters: each becomes a heading or a FAQ
 * entry with its answer first, and the writer says, per question, which heading
 * answers it or why it was left out (`questionCoverage`) — what L12b checks.
 * Related searches, suggestions and vocabulary steer the content; they are raw
 * search phrasing, so the model is told to rewrite them, never to copy them:
 * the check before publication refuses a query copied as typed.
 *
 * The form comes first (TYP-3): the format Google rewards on this query, read
 * from its top 10, and the sections several ranking pages share. Without a
 * readable SERP there is none, and the page follows its intent alone.
 *
 * Empty when the sheet has nothing to say: the page is then written as before.
 */
export function buildSearchResearchBlock(research: SearchResearch | undefined): string {
  if (!research) return ''
  const form = formOfResearch(research)
  const sections = research.commonSections ?? []
  if (!hasResearchToShare(research) && !form?.dominant && sections.length === 0) return ''

  const engines = [research.google && 'Google', research.bing && 'Bing'].filter(Boolean).join(' et ')
  const source = serpWasRead(research)
    ? `lu sur ${engines} pour « ${research.query} »`
    : `suggestions de saisie de Google et Bing pour « ${research.query} » (pages de resultats illisibles)`
  const lines: string[] = [`CE QUE LES GENS CHERCHENT — ${source} :`]

  if (form?.dominant) lines.push(formLine(form, form.dominant))
  if (sections.length > 0) {
    lines.push(
      `Sous-titres que plusieurs pages deja classees partagent (le terrain attendu : a couvrir quand ils concernent cette page, sous tes propres titres, jamais recopies) : ${sections.join(' | ')}`
    )
  }

  if (research.questions.length > 0) {
    lines.push(
      'Questions que les internautes posent vraiment, par ordre de priorite :',
      ...research.questions.map((question, index) => `${index + 1}. ${question.text}`),
      `- Chaque question devient un titre H2 ou H3, ou, si elle est secondaire, une question de la FAQ. La section ou la reponse commence par y repondre directement, en une ou deux phrases, puis developpe : ${COVERAGE_RULES.minSectionWords} mots au moins, sinon la question compte comme non traitee.`,
      "- La FAQ part de ces questions avant d'en inventer d'autres.",
      "- Une question n'est ecartee que si elle est hors sujet, porte sur une autre ville, sur une marque concurrente, ou demande une information absente des donnees fournies (prix, delai, chiffre : jamais invente). Le motif va dans \"questionCoverage\".",
    )
  }
  if (research.relatedSearches.length > 0) {
    lines.push(
      `Recherches associees (sous-themes a traiter quand ils concernent cette page, reformules en francais correct, jamais recopies tels quels) : ${research.relatedSearches.join(' ; ')}`
    )
  }
  if (research.suggestions.length > 0) {
    lines.push(`Ce que les gens tapent dans la barre de recherche (meme usage) : ${research.suggestions.join(' ; ')}`)
  }
  if (research.vocabulary.length > 0) {
    lines.push(
      `Vocabulaire des pages les mieux classees (a employer naturellement la ou il a du sens, jamais en liste ni en bloc) : ${research.vocabulary.join(', ')}`
    )
  }

  return `\n${lines.join('\n')}\n`
}

/**
 * What each dominant format asks of the page. A reading, not a template: it
 * says what the reader came for, never which sections to write.
 */
const FORM_GUIDANCE: Readonly<Record<SerpForm, { label: string; guidance: string }>> = {
  service: {
    label: "des pages de service d'entreprises",
    guidance:
      "Le lecteur cherche un prestataire : la page presente ce que l'entreprise fait sur ce sujet (la prestation, pour qui, comment, ou), puis repond a ses questions. Pas de dissertation.",
  },
  guide: {
    label: 'des guides et des articles',
    guidance:
      "Le lecteur cherche a comprendre : la page explique et repond d'abord ; l'offre de l'entreprise vient en appui, la ou elle aide, jamais en tete de page.",
  },
  liste: {
    label: 'des listes et des comparatifs',
    guidance:
      "Le lecteur compare : la page s'organise en options, criteres ou etapes clairement separes, un sous-titre chacun. Jamais de classement d'entreprises nommees, jamais de note ni de chiffre invente.",
  },
  produit: {
    label: 'des fiches produit de boutiques',
    guidance:
      "Le lecteur veut acheter un objet : la page ne pretend pas le vendre si l'offre de l'entreprise ne le dit pas ; elle aide a choisir et presente le service reel de l'entreprise.",
  },
  annuaire: {
    label: "des annuaires d'entreprises",
    guidance:
      "Le lecteur compare des prestataires : la page lui donne de quoi choisir (ce qui est fait, ou, comment, les preuves de l'offre), sans nommer ni denigrer aucun concurrent.",
  },
}

function formLine(form: SerpFormReading, dominant: SerpForm): string {
  const { label, guidance } = FORM_GUIDANCE[dominant]
  return (
    `Forme que Google recompense sur cette requete : ${label} (${form.counts[dominant]} des ${form.classified} premiers resultats). ` +
    `${guidance} Si la trame proposee du brief contredit cette forme, suis la forme.`
  )
}

// ─── Normalization ─────────────────────────────────────────────────────────

/**
 * The model's sources that can become a link: an absolute http(s) address and
 * words to put it on (GEN-2).
 *
 * Kept raw, a source with an empty anchor was rendered as `<a href="…"></a>` at
 * the foot of the page, and one with an empty URL as `<a href="">` — both
 * refused as « lien vide » (07-08/12/2026) on a page whose text was fine. The
 * smart linker trusts this list, so it is cleaned once, here, where the answer
 * becomes a page.
 */
export function usableExternalLinks(raw: unknown): GeneratedSeoPage['externalLinks'] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const { url, anchor, domain, relevance } = item as Record<string, unknown>
    const href = typeof url === 'string' ? url.trim() : ''
    const text = typeof anchor === 'string' ? anchor.trim() : ''
    const host = httpHost(href)
    if (!text || !host) return []
    return [{
      url: href,
      anchor: text,
      domain: typeof domain === 'string' && domain.trim() ? domain.trim() : host,
      relevance: typeof relevance === 'string' ? relevance.trim() : '',
    }]
  })
}

/** The host of an absolute http(s) URL, or null for anything a browser could not follow. */
function httpHost(value: string): string | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url.hostname.includes('.') ? url.hostname.replace(/^www\./, '') : null
  } catch {
    return null
  }
}

/**
 * Turn a parsed model answer into a page, reporting what is missing.
 *
 * The previous version filled every hole with `?? ''`, so a model that skipped
 * the meta description produced a page that looked complete and shipped with no
 * description at all. Missing fields are now either derived from data we
 * actually hold or reported in `anomalies`; a page with no body is refused
 * outright, because there is nothing to publish.
 */
export function normalizeResponse(
  parsed: unknown,
  opts: PageTypeGenerateOptions,
  adjustedLength: number,
  searchIntent: SearchIntent,
  fullRagContext?: RagGenerationContext
): GeneratedSeoPage {
  const p = (parsed ?? {}) as Partial<GeneratedSeoPage>
  const anomalies: PageAnomaly[] = []
  const context = `page ${opts.city || 'nationale'}`

  const htmlContent = firstNonEmpty(p.htmlContent)
  if (!htmlContent) {
    throw new AiOutputError(
      'missing_field',
      context,
      "Reponse IA inexploitable : le champ htmlContent est absent ou vide (aucun contenu d'article a publier)."
    )
  }

  // COPIED, not rebuilt. This line is the whole inversion of the change.
  //
  // The address is already written to `generations.slug`, and the partial unique
  // index (site_id, slug) has already guaranteed it is nobody else's. Running
  // the factory again here could only produce a different answer — the model may
  // have returned another slug, the brief may carry a third — and a page written
  // at one address while another is reserved is a page published on top of
  // something.
  //
  // Nothing creative is lost: `buildPageSlug` was already rerun on every
  // response and never once consulted what the site already served.
  const slug = opts.reservedSlug

  const title = firstNonEmpty(p.title, opts.planBrief?.proposed_title)
  if (!title) {
    anomalies.push({ field: 'title', severity: 'blocking', reason: 'Titre absent de la reponse IA.' })
  }
  const resolvedTitle = title || `${opts.businessType} ${opts.city}`.trim()

  // Derived, not invented: reusing the title and the business is the only
  // honest fallback. It is still reported so the gate can ask for a rewrite.
  const metaDescription = firstNonEmpty(p.metaDescription)
  if (!metaDescription) {
    anomalies.push({
      field: 'metaDescription',
      severity: 'blocking',
      reason: 'Meta description absente de la reponse IA (repli derive du titre).',
    })
  }
  const resolvedMeta = metaDescription
    || `${resolvedTitle} — ${opts.businessName}${opts.city ? ` à ${opts.city}` : ''}.`.slice(0, 155)

  const directAnswer = firstNonEmpty(p.directAnswer)
  if (!directAnswer) {
    anomalies.push({
      field: 'directAnswer',
      severity: 'blocking',
      reason: 'Bloc de reponse directe absent : la page ne peut pas etre reprise comme extrait.',
    })
  } else {
    const answerWords = countWords(directAnswer)
    if (answerWords < 35 || answerWords > 70) {
      anomalies.push({
        field: 'directAnswer',
        severity: 'warning',
        reason: `Reponse directe de ${answerWords} mots, hors cible 40-60.`,
      })
    }
    if (/\b(ci-dessous|plus bas|dans cet article|nous verrons|ci-apres|comme explique)\b/i.test(directAnswer)) {
      anomalies.push({
        field: 'directAnswer',
        severity: 'warning',
        reason: 'Reponse directe non autosuffisante : elle renvoie a la suite de la page.',
      })
    }
  }

  const externalLinks = usableExternalLinks(p.externalLinks)
  const droppedLinks = (Array.isArray(p.externalLinks) ? p.externalLinks.length : 0) - externalLinks.length
  if (droppedLinks > 0) {
    anomalies.push({
      field: 'externalLinks',
      severity: 'warning',
      reason: `${droppedLinks} source(s) ecartee(s) : sans adresse http(s) valide ou sans texte d'ancre.`,
    })
  }

  const faqItems = Array.isArray(p.faqItems) ? p.faqItems : []
  // One minimum for every page, the gate's own (TYP-5).
  if (faqItems.length < AUDIT_THRESHOLDS.faqMin) {
    anomalies.push({
      field: 'faqItems',
      severity: 'warning',
      reason: `${faqItems.length} question(s) FAQ pour un minimum de ${AUDIT_THRESHOLDS.faqMin}.`,
    })
  }

  const secondaryKeywords = (Array.isArray(p.secondaryKeywords) ? p.secondaryKeywords : null)
    ?? opts.planBrief?.secondary_keywords
    ?? []
  if (secondaryKeywords.length < 8) {
    anomalies.push({
      field: 'secondaryKeywords',
      severity: 'warning',
      reason: `${secondaryKeywords.length} mot(s)-cle secondaire(s) pour un minimum de 8.`,
    })
  }

  const internalLinks = Array.isArray(p.internalLinks) ? p.internalLinks : []
  if (internalLinks.length === 0) {
    anomalies.push({
      field: 'internalLinks',
      severity: 'warning',
      reason: 'Aucun lien interne suggere : la page reste isolee du maillage.',
    })
  }

  // What the writer says it did with each question it was given (SERP-4).
  // Stored as declared; L12b checks it against the page.
  const askedQuestions = opts.searchResearch?.questions.map((question) => question.text) ?? []
  const questionCoverage = askedQuestions.length > 0
    ? readDeclaredCoverage(askedQuestions, (parsed as { questionCoverage?: unknown } | null)?.questionCoverage)
    : undefined
  if (questionCoverage && questionCoverage.every((entry) => !entry.heading && !entry.skippedBecause)) {
    anomalies.push({
      field: 'questionCoverage',
      severity: 'warning',
      reason: `Couverture des questions non rendue : ${askedQuestions.length} question(s) sans titre ni motif.`,
    })
  }

  const isoDate = todayIso()
  const wordCount = countHtmlWords(htmlContent)

  // Built from data, never written by the model (TYP-4): a schema the model
  // still sends is ignored. Same four strings, read unchanged downstream.
  const gbp = opts.googleContext?.gbp
  const schemas = buildPageSchemas({
    siteUrl: opts.siteUrl,
    slug,
    title: resolvedTitle,
    metaDescription: resolvedMeta,
    businessName: opts.businessName,
    city: opts.city,
    datePublished: isoDate,
    dateModified: isoDate,
    faqItems,
    parent: opts.pillarSlug && opts.pillarTitle ? { slug: opts.pillarSlug, title: opts.pillarTitle } : null,
    offer: opts.offer,
    gbp: gbp ? { address: gbp.address, phone: gbp.phone } : null,
  })

  return {
    title: resolvedTitle,
    metaDescription: resolvedMeta,
    slug,
    focusKeyword: firstNonEmpty(opts.planBrief?.target_keyword, p.focusKeyword)
      || `${opts.businessType} ${opts.city}`.trim(),
    secondaryKeywords,
    ogTitle: firstNonEmpty(p.ogTitle, p.title) || resolvedTitle,
    ogDescription: firstNonEmpty(p.ogDescription, p.metaDescription) || resolvedMeta,
    twitterTitle: firstNonEmpty(p.twitterTitle, p.ogTitle, p.title) || resolvedTitle,
    twitterDescription: firstNonEmpty(p.twitterDescription, p.ogDescription, p.metaDescription) || resolvedMeta,
    htmlContent,
    schemaLocalBusiness: schemas.localBusiness,
    schemaFaqPage: schemas.faqPage,
    schemaBreadcrumb: schemas.breadcrumb,
    schemaArticle: schemas.article,
    internalLinks,
    internalLinksHtml: Array.isArray(p.internalLinksHtml) ? p.internalLinksHtml : [],
    faqItems,
    imageAlts: Array.isArray(p.imageAlts) ? p.imageAlts : [],
    ctaText: firstNonEmpty(p.ctaText) || 'Nous contacter',
    targetLength: adjustedLength,
    // Measured instead of self-reported: a model's own word count is guesswork,
    // and this field is what downstream reporting reads.
    estimatedWordCount: wordCount,
    readingTimeMinutes: Math.max(1, Math.ceil(wordCount / 200)),
    directAnswer: directAnswer || undefined,
    author: opts.businessName,
    datePublished: isoDate,
    dateModified: isoDate,
    searchIntent,
    anomalies,
    pageType: opts.pageType,
    externalLinks,
    parentSlug: opts.pillarSlug,
    relatedSlugs: Array.isArray(p.relatedSlugs) ? p.relatedSlugs : [],
    // The sheet the page was written from, and what it says it did with it:
    // both travel into `page_payload` (décision 39), for the screen and L12b.
    ...(opts.searchResearch ? { searchResearch: opts.searchResearch } : {}),
    ...(questionCoverage ? { questionCoverage } : {}),
    // RAG stats
    ragStats: fullRagContext?.stats,
    // RAG context blocks for reference
    ragContext: fullRagContext ? {
      taxonomy: fullRagContext.promptBlocks.taxonomy || undefined,
      competitor: fullRagContext.promptBlocks.competitor || undefined,
      google: fullRagContext.promptBlocks.google || undefined,
      structure: fullRagContext.promptBlocks.structure || undefined,
    } : undefined,
  }
}

/**
 * True when the page carries a defect that must stop publication.
 *
 * Exposed for the publication gate: the generator reports, it does not decide.
 */
export function hasBlockingAnomaly(page: Pick<GeneratedPage, 'anomalies'>): boolean {
  return (page.anomalies ?? []).some((anomaly) => anomaly.severity === 'blocking')
}

/**
 * Get site ID from URL by querying Supabase
 */
async function getSiteIdFromUrl(siteUrl: string): Promise<string | null> {
  try {
    const { createServiceClient } = await import('@/lib/supabase')
    const supabase = createServiceClient()
    const { data } = await supabase
      .from('sites')
      .select('id')
      .eq('url', siteUrl)
      .maybeSingle()
    return data?.id || null
  } catch {
    return null
  }
}

/**
 * Get campaign from siteId
 */
async function getCampaignFromSite(siteId: string): Promise<import('@/lib/types').Campaign | null> {
  try {
    const { createServiceClient } = await import('@/lib/supabase')
    const supabase = createServiceClient()
    const { data } = await supabase
      .from('campaigns')
      .select('*')
      .eq('site_id', siteId)
      .eq('is_active', true)
      .limit(1)
      .single()
    return data as import('@/lib/types').Campaign | null
  } catch {
    return null
  }
}
