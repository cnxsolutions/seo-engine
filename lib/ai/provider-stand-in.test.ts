// L9 — Claude stands in for OpenAI, only when OpenAI cannot answer at all: on
// the background tasks since L9, on the writing of a page since 01/12/2026
// (IA-4) — always on the caller's request (`standIn`), never by default.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const keys = vi.hoisted(() => ({ openai: 'sk-openai' as string | null, anthropic: 'sk-ant' as string | null }))
vi.mock('@/lib/settings/values', () => ({
  openAiKey: async () => keys.openai,
  anthropicKey: async () => keys.anthropic,
}))

import * as anthropic from './anthropic'
import * as openai from './openai'
import { forgetOpenAiOutage, generateJson, OUTAGE_MEMORY_MS, STAND_IN_MAX_TOKENS, standInBudget, standInModel, unfence } from './provider'

const NO_CREDIT = Object.assign(new Error('429 You have no credits remaining.'), {
  status: 429,
  type: 'insufficient_quota',
  code: 'credit_balance_exhausted',
})

const ASK = { systemPrompt: 's', userPrompt: 'u', model: 'gpt-4o-mini', maxTokens: 500, temperature: 0.4 }

let create: ReturnType<typeof vi.fn>
let claude: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  keys.openai = 'sk-openai'
  keys.anthropic = 'sk-ant'
  forgetOpenAiOutage()
  create = vi.fn(async () => {
    throw NO_CREDIT
  })
  vi.spyOn(openai, 'getOpenAiClient').mockResolvedValue({ chat: { completions: { create } } } as never)
  claude = vi.spyOn(anthropic, 'generateWithAnthropic').mockResolvedValue('```json\n{"ok":true}\n```')
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('generateJson — Claude prend le relais des tâches de fond', () => {
  it('sans crédit OpenAI, Claude Haiku répond à la place du petit modèle, sans la clôture markdown', async () => {
    expect(await generateJson({ ...ASK, standIn: true })).toBe('{"ok":true}')
    expect(claude).toHaveBeenCalledWith(expect.objectContaining({ model: 'claude-haiku-4-5', maxTokens: 1500 }))
  })

  it('ne frappe plus à la porte d’OpenAI pendant dix minutes, puis réessaie', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await generateJson({ ...ASK, standIn: true })
    await generateJson({ ...ASK, standIn: true })
    expect(create).toHaveBeenCalledTimes(1)
    expect(claude).toHaveBeenCalledTimes(2)

    vi.setSystemTime(Date.now() + OUTAGE_MEMORY_MS + 1)
    await generateJson({ ...ASK, standIn: true })
    expect(create).toHaveBeenCalledTimes(2)
  })

  it('une clé changée dans Paramètres est essayée tout de suite', async () => {
    await generateJson({ ...ASK, standIn: true })
    keys.openai = 'sk-rechargee'
    create.mockResolvedValueOnce({ choices: [{ finish_reason: 'stop', message: { content: '{"openai":true}' } }] })
    expect(await generateJson({ ...ASK, standIn: true })).toBe('{"openai":true}')
  })

  it('sans clé Anthropic, dit quoi faire au lieu de renvoyer le 429 seul', async () => {
    keys.anthropic = null
    await expect(generateJson({ ...ASK, standIn: true })).rejects.toThrow(/crédit épuisé.*aucune clé Anthropic/)
    expect(claude).not.toHaveBeenCalled()
  })

  it('une limite de débit passagère reste à l’appelant', async () => {
    create.mockRejectedValueOnce(Object.assign(new Error('429 Rate limit'), { status: 429, code: 'rate_limit_exceeded' }))
    await expect(generateJson({ ...ASK, standIn: true })).rejects.toThrow('Rate limit')
    expect(claude).not.toHaveBeenCalled()
  })

  it('sans `standIn`, l’appel reste chez OpenAI et l’erreur revient telle quelle', async () => {
    await expect(generateJson({ ...ASK, model: 'gpt-5.5' })).rejects.toThrow('no credits')
    expect(claude).not.toHaveBeenCalled()
  })

  it('Sonnet, qui remplace gpt-5.5 pour écrire une page, réfléchit peu et a toute la marge', async () => {
    await generateJson({ ...ASK, model: 'gpt-5.5', maxTokens: 6300, standIn: true })
    expect(claude).toHaveBeenCalledWith(expect.objectContaining({ model: 'claude-sonnet-5', maxTokens: STAND_IN_MAX_TOKENS, effort: 'low' }))
  })

  it('dit à l’appelant quel Claude a répondu, et pourquoi', async () => {
    const onStandIn = vi.fn()
    await generateJson({ ...ASK, model: 'gpt-5.5', standIn: true, onStandIn })
    expect(onStandIn).toHaveBeenCalledWith('claude-sonnet', 'no_credit')
  })

  it('ne dit rien quand OpenAI a répondu', async () => {
    create.mockResolvedValueOnce({ choices: [{ finish_reason: 'stop', message: { content: '{"openai":true}' } }] })
    const onStandIn = vi.fn()
    await generateJson({ ...ASK, standIn: true, onStandIn })
    expect(onStandIn).not.toHaveBeenCalled()
  })
})

describe('standInModel', () => {
  it('le petit modèle pour le petit, Sonnet pour les autres', () => {
    expect(standInModel('gpt-4o-mini')).toBe('claude-haiku')
    expect(standInModel('gpt-5.4-mini')).toBe('claude-haiku')
    expect(standInModel('gpt-4o')).toBe('claude-sonnet')
    expect(standInModel('gpt-5.5')).toBe('claude-sonnet')
  })
})

describe('standInBudget — Claude écrit le même JSON en plus de jetons', () => {
  it('le plan de 14 jours, coupé à 7 000 le 30/11, reçoit 20 000', () => {
    expect(standInBudget('gpt-5.4-mini', 7000)).toBe(20_000)
  })

  it('trois fois le budget prévu pour GPT, ou le vrai plafond d’OpenAI s’il est plus haut', () => {
    expect(standInBudget('gpt-4o-mini', 2000)).toBe(6000)
    expect(standInBudget('gpt-4o-mini', 300)).toBe(900)
    expect(standInBudget('gpt-5.4-mini', 1000)).toBe(9000)
  })

  it('jamais au-delà de ce que le SDK d’Anthropic accepte sans streaming', () => {
    expect(standInBudget('gpt-5.5', 8000)).toBe(STAND_IN_MAX_TOKENS)
    expect((60 * 60 * STAND_IN_MAX_TOKENS) / 128_000).toBeLessThanOrEqual(10 * 60)
  })
})

describe('unfence', () => {
  it('ôte la clôture markdown, laisse le reste', () => {
    expect(unfence('```json\n{"a":1}\n```')).toBe('{"a":1}')
    expect(unfence('```\n[1,2]\n```')).toBe('[1,2]')
    expect(unfence('{"a":1}')).toBe('{"a":1}')
  })
})
