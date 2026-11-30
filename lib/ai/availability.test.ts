import { describe, expect, it } from 'vitest'
import { isOutOfCredit, OpenAiKeyMissingError, openAiOutage } from './availability'

describe('openAiOutage — OpenAI ne peut pas répondre, ou a seulement échoué cette fois', () => {
  it('reconnaît une clé absente, une clé refusée, un crédit épuisé', () => {
    expect(openAiOutage(new OpenAiKeyMissingError())).toBe('missing_key')
    expect(openAiOutage({ status: 401, message: 'Incorrect API key provided' })).toBe('refused_key')
    // La réponse vue le 30/11 pour un compte à zéro, telle que le SDK la porte.
    expect(openAiOutage({ status: 429, type: 'insufficient_quota', code: 'credit_balance_exhausted' })).toBe('no_credit')
    expect(openAiOutage({ status: 429, error: { code: 'insufficient_quota' } })).toBe('no_credit')
  })

  it('laisse à l’appelant une limite de débit, une surcharge, une coupure réseau', () => {
    expect(openAiOutage({ status: 429, type: 'requests', code: 'rate_limit_exceeded' })).toBeNull()
    expect(openAiOutage({ status: 500 })).toBeNull()
    expect(openAiOutage(new Error('fetch failed'))).toBeNull()
    expect(openAiOutage(null)).toBeNull()
  })
})

describe('isOutOfCredit', () => {
  it('lit le type comme le code', () => {
    expect(isOutOfCredit({ type: 'insufficient_quota' })).toBe(true)
    expect(isOutOfCredit({ code: 'credit_balance_exhausted' })).toBe(true)
    expect(isOutOfCredit({ code: 'rate_limit_exceeded' })).toBe(false)
    expect(isOutOfCredit(undefined)).toBe(false)
  })
})
