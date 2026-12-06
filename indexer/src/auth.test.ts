// ─────────────────────────────────────────────────────────────────────────────
// auth — le jeton partage entre le moteur et l'indexer
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it } from 'vitest'
import { bearerMatches, isUsableToken } from './auth.ts'

const TOKEN = 'a'.repeat(64)

describe('bearerMatches', () => {
  it('accepte le bon jeton', () => {
    expect(bearerMatches(`Bearer ${TOKEN}`, TOKEN)).toBe(true)
  })

  it('refuse un autre jeton, un jeton absent ou mal forme', () => {
    expect(bearerMatches(`Bearer ${'b'.repeat(64)}`, TOKEN)).toBe(false)
    expect(bearerMatches(undefined, TOKEN)).toBe(false)
    expect(bearerMatches(TOKEN, TOKEN)).toBe(false)
    expect(bearerMatches('Bearer ', TOKEN)).toBe(false)
  })

  it('un jeton trop court cote serveur ne laisse rien passer, meme le jeton lui-meme', () => {
    expect(isUsableToken('court')).toBe(false)
    expect(bearerMatches('Bearer court', 'court')).toBe(false)
    expect(bearerMatches('Bearer ', '')).toBe(false)
  })
})
