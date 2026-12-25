import { anthropicKey, openAiKey } from '@/lib/settings/values'
import { openAiOutage, OUTAGE_TEXT, type OpenAiOutage } from './availability'
import { getOpenAiClient } from './openai'
import { DEFAULT_ANTHROPIC_MODEL, generateWithAnthropic } from './anthropic'

export type AiModel =
  | 'gpt-5.5'
  | 'gpt-5.4'
  | 'gpt-5.4-mini'
  | 'gpt-4o'
  | 'gpt-4o-mini'
  | 'claude-haiku'
  | 'claude-sonnet'
  | 'claude-opus'

/**
 * OpenAI models that reject `temperature`.
 *
 * Verified against the live API rather than assumed — the boundary is not the
 * generation: `gpt-5.4-mini` accepts 0.6 while `gpt-5.5` answers
 * "Only the default (1) value is supported". Since the rule cannot be derived
 * from the version number, the safe direction is to drop the parameter for the
 * whole GPT-5 family. Default sampling is fine here: creative writing does not
 * need a lowered temperature, and JSON structure is already constrained by
 * `response_format`.
 */
const OPENAI_SAMPLING_REJECTED = /^(gpt-5|o[1-9])/

/**
 * OpenAI reasoning models: the same family, for a different reason.
 *
 * They spend hidden reasoning tokens out of the SAME `max_completion_tokens`
 * budget as the visible answer. The callers size `maxTokens` for the page alone
 * (`estimateMaxOutputTokens`), so `gpt-5.5` used up the 6000 tokens reasoning and
 * every page came back cut: "Reponse OpenAI tronquee (gpt-5.5) : la limite de
 * 6000 tokens", three attempts per slot, no page produced for days.
 *
 * Two levers, both needed. `low` effort keeps the reasoning short (the page is
 * writing, not problem solving) and is accepted by every reasoning model; the
 * headroom absorbs what reasoning remains. Unused tokens are not billed, so the
 * headroom costs nothing when it is not needed.
 */
const OPENAI_REASONING_MODEL = /^(gpt-5|o[1-9])/
const REASONING_HEADROOM_TOKENS = 8000

/** The token settings for one OpenAI call, `outputTokens` being the visible answer's budget. */
export function openAiTokenSettings(model: string, outputTokens: number): {
  max_completion_tokens: number
  reasoning_effort?: 'low'
} {
  if (!OPENAI_REASONING_MODEL.test(model)) return { max_completion_tokens: outputTokens }
  return { max_completion_tokens: outputTokens + REASONING_HEADROOM_TOKENS, reasoning_effort: 'low' }
}

/**
 * Claude 5 models: the same trap, on the Anthropic side.
 *
 * Without a `thinking` parameter they think anyway (adaptive, effort `high` by
 * default), and the thinking comes out of the SAME `max_tokens` as the answer.
 * Every Claude Sonnet 5 page of the week of 01/12 came back cut — 9 800 tokens
 * for an 800-word page, 20 000 when standing in for gpt-5.5 — while Haiku 4.5,
 * which does not think unasked, published. Same two levers as OpenAI: `low`
 * effort, and headroom up to the SDK's non-streamed ceiling. Haiku 4.5 rejects
 * the effort parameter: it is left exactly as asked.
 */
const CLAUDE_THINKS_BY_DEFAULT = /^claude-(opus|sonnet|haiku|fable|mythos)-5/

/** The token settings for one Claude call, `outputTokens` being the visible answer's budget. */
export function anthropicTokenSettings(apiModelId: string, outputTokens: number): {
  maxTokens: number
  effort?: 'low'
} {
  if (!CLAUDE_THINKS_BY_DEFAULT.test(apiModelId)) return { maxTokens: outputTokens }
  return { maxTokens: Math.min(outputTokens + REASONING_HEADROOM_TOKENS, STAND_IN_MAX_TOKENS), effort: 'low' }
}

/**
 * Models offered for page generation, in the order the UI shows them.
 *
 * Declared once and imported by every selector: the three dropdowns that used to
 * hard-code their own lists had already drifted apart, one of them still
 * offering a model no other screen knew about.
 *
 * `gpt-5.5` leads because length is the engine's current bottleneck — gpt-4o-mini
 * wrote 300-900 words whatever the brief asked for, which rejected six pages out
 * of seven at the quality gate.
 */
export const AI_MODEL_OPTIONS: Array<{ value: AiModel; label: string; hint: string }> = [
  { value: 'gpt-5.5', label: 'GPT-5.5', hint: 'Recommande — pages longues et structurees' },
  { value: 'gpt-5.4', label: 'GPT-5.4', hint: 'Equilibre qualite / cout' },
  { value: 'gpt-5.4-mini', label: 'GPT-5.4 Mini', hint: 'Rapide, pour pages courtes' },
  { value: 'claude-sonnet', label: 'Claude Sonnet 5', hint: 'Alternative Anthropic' },
  { value: 'claude-opus', label: 'Claude Opus 5', hint: 'Le plus capable, le plus cher' },
  { value: 'claude-haiku', label: 'Claude Haiku 4.5', hint: 'Rapide et economique' },
  { value: 'gpt-4o', label: 'GPT-4o', hint: 'Generation precedente' },
  { value: 'gpt-4o-mini', label: 'GPT-4o Mini', hint: 'Generation precedente, economique' },
]

/** Default for a new campaign, and the fallback when none is stored. */
export const DEFAULT_GENERATION_MODEL: AiModel = 'gpt-5.5'

/**
 * Model used to draft the editorial plan.
 *
 * A separate, cheaper tier on purpose: producing thirty JSON briefs is a
 * structured task, not a writing one, and it runs on every plan preview.
 */
export const DEFAULT_PLANNING_MODEL: AiModel = 'gpt-5.4-mini'

/**
 * Short names stored in `campaigns.ai_model` → real API identifiers.
 *
 * The previous `'claude-sonnet': 'claude-sonnet-4-6-20250514'` mixed a 4.6
 * version with the release date of Sonnet 4 and would have returned a 404. It
 * stayed latent only because no UI selector offered `claude-sonnet`.
 *
 * Claude 5 identifiers are used AS-IS: `claude-opus-5` and `claude-sonnet-5`
 * take no date suffix. `claude-haiku-4-5` is the alias of the 4.5 snapshot
 * (`claude-haiku-4-5-20251001`); both resolve to the same model.
 *
 * Canonical identifiers are also keys of the map so that a campaign storing a
 * real API id keeps working.
 */
const ANTHROPIC_MODEL_MAP: Record<string, string> = {
  'claude-haiku': 'claude-haiku-4-5',
  'claude-sonnet': 'claude-sonnet-5',
  'claude-opus': 'claude-opus-5',
  'claude-haiku-4-5': 'claude-haiku-4-5',
  'claude-sonnet-5': 'claude-sonnet-5',
  'claude-opus-5': 'claude-opus-5',
}

/**
 * Models that reject `temperature` / `top_p` / `top_k` with a 400.
 *
 * The whole Claude 5 generation (and Opus 4.7/4.8) dropped sampling
 * parameters. Sending one is not a degraded request, it is a failed one — so
 * the parameter is dropped for those models rather than passed through.
 */
const SAMPLING_PARAMS_REJECTED = /^claude-(opus-5|sonnet-5|fable-5|mythos-5|opus-4-[78])/

export function isAnthropicModel(model: string): boolean {
  return model.startsWith('claude-')
}

/**
 * Resolve a stored model name to the identifier the Anthropic API expects.
 *
 * Unknown `claude-*` values are passed through unchanged so a new model can be
 * used from the database without a deploy; only the aliases above are rewritten.
 */
export function resolveAnthropicModel(model: string): string {
  return ANTHROPIC_MODEL_MAP[model] || model || DEFAULT_ANTHROPIC_MODEL
}

export function supportsTemperature(apiModelId: string): boolean {
  return !SAMPLING_PARAMS_REJECTED.test(apiModelId)
}

export interface GenerateJsonOptions {
  systemPrompt: string
  userPrompt: string
  model: string
  maxTokens?: number
  temperature?: number
  /**
   * When OpenAI cannot answer at all — no key, a refused key, no credit —
   * Claude answers instead (docs/cadrage.md IA-1 and IA-4). Background tasks
   * since L9; the writing of a page since 01/12/2026, when a week of slots
   * died on an empty OpenAI account while an Anthropic key sat unused. A page
   * written that way says so (`onStandIn`), because its campaign chose
   * another writer.
   */
  standIn?: boolean
  /** Told which Claude model answered, when one stood in. */
  onStandIn?: (model: AiModel, outage: OpenAiOutage) => void
}

export async function generateJson(opts: GenerateJsonOptions): Promise<string> {
  if (isAnthropicModel(opts.model)) return generateClaudeJson(opts)
  if (!opts.standIn) return generateOpenAiJson(opts)

  const key = await openAiKey()
  const known = currentOutage(key)
  if (known) return standInFor(opts, known)

  try {
    return await generateOpenAiJson(opts)
  } catch (error) {
    const outage = openAiOutage(error)
    if (!outage) throw error
    recordOutage(outage, key)
    return standInFor(opts, outage, error)
  }
}

// ─── Claude standing in for OpenAI ───────────────────────────────────────────

/** The Claude model that takes a background task over: the small tier for the small tier. */
export function standInModel(openAiModel: string): AiModel {
  return /mini/.test(openAiModel) ? 'claude-haiku' : 'claude-sonnet'
}

/**
 * Above this, the Anthropic SDK refuses a non-streamed request: it expects more
 * than ten minutes of generation (60 min × tokens / 128 000 > 10 min, i.e.
 * 21 333 tokens) and asks for streaming instead.
 */
export const STAND_IN_MAX_TOKENS = 20_000

/**
 * The output budget Claude gets when it stands in. The callers size `maxTokens`
 * for GPT's answer: Claude, writing the same JSON, cut the plan of a 14-day
 * cycle at 7 000 tokens (30/11) where `gpt-5.4-mini` was given 15 000 with its
 * reasoning headroom. Three times the caller's budget, or OpenAI's real
 * ceiling when it is higher; unused tokens are not billed.
 */
export function standInBudget(openAiModel: string, maxTokens: number): number {
  const openAiCeiling = openAiTokenSettings(openAiModel, maxTokens).max_completion_tokens
  return Math.min(Math.max(openAiCeiling, maxTokens * 3), STAND_IN_MAX_TOKENS)
}

/** An outage is remembered this long, so that each background call does not knock on OpenAI first. */
export const OUTAGE_MEMORY_MS = 10 * 60 * 1000

interface OutageRecord {
  outage: OpenAiOutage
  /** The key it was seen with: a key changed in Paramètres is tried again at once. */
  key: string | null
  until: number
  /** Said once in the journal per outage, not on every call. */
  announced: boolean
}

// On `globalThis`: the scheduler and the routes load this module in two module
// graphs (CLAUDE.md, Paramètres), and an outage seen by one is true for both.
const OUTAGE_KEY = Symbol.for('seo-engine.openai-outage')
const outageHolder = globalThis as typeof globalThis & { [OUTAGE_KEY]?: OutageRecord | null }

function currentOutage(key: string | null, now = Date.now()): OpenAiOutage | null {
  const record = outageHolder[OUTAGE_KEY]
  return record && record.key === key && now < record.until ? record.outage : null
}

function recordOutage(outage: OpenAiOutage, key: string | null, now = Date.now()): void {
  outageHolder[OUTAGE_KEY] = { outage, key, until: now + OUTAGE_MEMORY_MS, announced: false }
}

/** The outage seen in the last ten minutes, for the home page; null also means « not known ». */
export const knownOpenAiOutage = async (): Promise<OpenAiOutage | null> => currentOutage(await openAiKey())

/** For the tests: forget any outage seen. */
export function forgetOpenAiOutage(): void {
  outageHolder[OUTAGE_KEY] = null
}

async function standInFor(opts: GenerateJsonOptions, outage: OpenAiOutage, cause?: unknown): Promise<string> {
  if (!(await anthropicKey())) {
    throw new Error(
      `OpenAI ne répond pas (${OUTAGE_TEXT[outage]}) et aucune clé Anthropic ne peut prendre le relais : ` +
        'recharger OpenAI ou saisir une clé Anthropic dans Paramètres.',
      { cause },
    )
  }
  const claude = standInModel(opts.model)
  opts.onStandIn?.(claude, outage)
  const record = outageHolder[OUTAGE_KEY]
  if (record && !record.announced) {
    record.announced = true
    console.warn(`[ai] OpenAI indisponible (${OUTAGE_TEXT[outage]}) : ${claude} prend le relais des tâches de fond pour ${OUTAGE_MEMORY_MS / 60_000} min`)
  }
  return generateClaudeJson({ ...opts, model: claude, maxTokens: standInBudget(opts.model, opts.maxTokens ?? 4096) })
}

// ─── The two providers ───────────────────────────────────────────────────────

/**
 * Claude asked for JSON. Told to answer with JSON only, it still wraps it in a
 * markdown fence now and then; the fence is taken off here, once, rather than
 * by every caller's `JSON.parse`.
 */
async function generateClaudeJson(opts: GenerateJsonOptions): Promise<string> {
  const { systemPrompt, userPrompt, model, maxTokens = 4096, temperature = 0.65 } = opts
  const anthropicModel = resolveAnthropicModel(model)
  const jsonSystemPrompt = `${systemPrompt}\n\nIMPORTANT: Reponds UNIQUEMENT en JSON valide. Pas de markdown, pas de backticks, pas de texte avant ou apres le JSON.`
  const tokens = anthropicTokenSettings(anthropicModel, maxTokens)
  const text = await generateWithAnthropic({
    systemPrompt: jsonSystemPrompt,
    userPrompt,
    model: anthropicModel,
    maxTokens: tokens.maxTokens,
    effort: tokens.effort,
    temperature: supportsTemperature(anthropicModel) ? temperature : undefined,
  })
  return unfence(text)
}

/** The JSON inside a markdown fence (« ```json » … « ``` »); anything else untouched. */
export function unfence(text: string): string {
  const fenced = text.trim().match(/^```[a-z]*\s*\n([\s\S]*?)\n?```$/i)
  return fenced ? fenced[1].trim() : text
}

async function generateOpenAiJson(opts: GenerateJsonOptions): Promise<string> {
  const { systemPrompt, userPrompt, model, maxTokens = 4096, temperature = 0.65 } = opts
  // `max_completion_tokens`, never `max_tokens`.
  //
  // The GPT-5 family rejects `max_tokens` outright ("is not supported with this
  // model. Use 'max_completion_tokens' instead"), while gpt-4o and gpt-4o-mini
  // accept BOTH — verified by probing each of them. Sending the new name
  // unconditionally therefore removes a branch instead of adding one, and a
  // model swap in the campaign settings can no longer 400 on its first call.
  const tokens = openAiTokenSettings(model, maxTokens)
  const response = await (await getOpenAiClient()).chat.completions.create({
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    ...(OPENAI_SAMPLING_REJECTED.test(model) ? {} : { temperature }),
    response_format: { type: 'json_object' },
    ...tokens,
  })

  const choice = response.choices[0]

  // Same reasoning as the Anthropic path: a cut response must not travel as if
  // it were a complete one.
  if (choice?.finish_reason === 'length') {
    // The reasoning share is reported because it is the half nobody sees: a
    // limit that looks generous for an 800-word page can still be eaten by it.
    const reasoning = response.usage?.completion_tokens_details?.reasoning_tokens
    throw new Error(
      `Reponse OpenAI tronquee (${model}) : la limite de ${tokens.max_completion_tokens} tokens de sortie a ete atteinte` +
        (reasoning ? ` (dont ${reasoning} de raisonnement)` : '') +
        `. Reduire la longueur cible ou augmenter maxTokens.`
    )
  }

  const content = choice?.message?.content?.trim()
  if (!content) {
    throw new Error(
      `Reponse OpenAI vide (${model}, finish_reason=${choice?.finish_reason ?? 'inconnu'}).`
    )
  }

  return content
}
