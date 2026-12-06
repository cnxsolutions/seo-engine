// ─────────────────────────────────────────────────────────────────────────────
// generateWithAnthropic — what actually leaves for the API
// ─────────────────────────────────────────────────────────────────────────────

import { beforeEach, describe, expect, it, vi } from 'vitest'

const create = vi.hoisted(() => vi.fn())
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create } } }))
vi.mock('@/lib/settings/values', () => ({ anthropicKey: async () => 'sk-ant' }))

const { generateWithAnthropic } = await import('./anthropic')

const ANSWER = { content: [{ type: 'text', text: '{"ok":true}' }], stop_reason: 'end_turn' }

beforeEach(() => {
  create.mockReset()
  create.mockResolvedValue(ANSWER)
})

describe('generateWithAnthropic', () => {
  it('sends the effort inside output_config', async () => {
    await generateWithAnthropic({ systemPrompt: 's', userPrompt: 'u', model: 'claude-sonnet-5', maxTokens: 17_800, effort: 'low' })

    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      model: 'claude-sonnet-5',
      max_tokens: 17_800,
      output_config: { effort: 'low' },
    }))
  })

  it('sends neither effort nor temperature when the caller gives none', async () => {
    await generateWithAnthropic({ systemPrompt: 's', userPrompt: 'u', model: 'claude-haiku-4-5', maxTokens: 6300 })

    const request = create.mock.calls[0][0] as Record<string, unknown>
    expect(request).not.toHaveProperty('output_config')
    expect(request).not.toHaveProperty('temperature')
  })

  it('still names a cut answer as such', async () => {
    create.mockResolvedValue({ content: [{ type: 'text', text: '{"tit' }], stop_reason: 'max_tokens' })

    await expect(generateWithAnthropic({ systemPrompt: 's', userPrompt: 'u', model: 'claude-sonnet-5', maxTokens: 17_800, effort: 'low' }))
      .rejects.toThrow(/tronquee \(claude-sonnet-5\).*17800/)
  })
})
